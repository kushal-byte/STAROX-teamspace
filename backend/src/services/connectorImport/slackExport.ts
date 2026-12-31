/**
 * Slack history import from the customer's own Slack export file.
 *
 * Why a file and not the API: Slack's API terms forbid third-party apps
 * from bulk-exporting message data or keeping persistent copies of it, and
 * non-Marketplace apps are rate limited to 15 messages a minute on history
 * reads. A workspace export is the customer's own data, produced by Slack's
 * own admin tool — uploading it here is the customer moving their data, not
 * an app scraping it.
 *
 * What is imported: public channels only (channels.json). DMs and private
 * channels, which only appear in Business+/Enterprise "full" exports, are
 * deliberately skipped — those conversations were never visible to the
 * whole team in Slack either.
 *
 * Each channel becomes a Wire channel (tagged with the import id so
 * deleting the import deletes it). Messages keep their original timestamp,
 * author name and thread structure, and are written with origin "slack" —
 * the same shape the live Slack mirror uses — so Wire already renders them.
 */
import AdmZip from "adm-zip";
import { Types } from "mongoose";
import { WireConversationModel, WireMessageModel } from "../../models/WireModel";
import { PmxConnectorImportModel } from "../../models/Pmx";
import { assertCanCreateWireChannel } from "../../stubs/limits";
import { importRunner } from "./runner";

const MAX_MESSAGES = 50_000;
const BODY_CAP = 8000;
const INSERT_BATCH = 1000;

interface SlackUser { name: string; avatar?: string }

interface ParsedChannel {
  id: string;
  name: string;
  purpose?: string;
  messages: any[];
}

export interface ParsedSlackExport {
  channels: ParsedChannel[];
  users: Map<string, SlackUser>;
}

function readJson(zip: AdmZip, path: string): any {
  const entry = zip.getEntry(path);
  if (!entry) return null;
  try {
    return JSON.parse(entry.getData().toString("utf8"));
  } catch {
    return null;
  }
}

/** Parse and validate the export up front, so a wrong file is rejected in
 *  the upload request instead of failing silently in the background. */
export function parseSlackExport(buffer: Buffer): ParsedSlackExport {
  let zip: AdmZip;
  try {
    zip = new AdmZip(buffer);
  } catch {
    throw new Error("That file is not a valid .zip archive.");
  }

  // Exports are sometimes re-zipped with an extra top-level folder.
  const entries = zip.getEntries().filter((e) => !e.isDirectory);
  const channelsEntry = entries.find((e) => /(^|\/)channels\.json$/.test(e.entryName));
  if (!channelsEntry) throw new Error("This doesn't look like a Slack export — channels.json is missing.");
  const root = channelsEntry.entryName.replace(/channels\.json$/, "");

  const channelList = readJson(zip, `${root}channels.json`);
  if (!Array.isArray(channelList)) throw new Error("channels.json in this export could not be read.");

  const users = new Map<string, SlackUser>();
  const userList = readJson(zip, `${root}users.json`);
  if (Array.isArray(userList)) {
    for (const u of userList) {
      if (!u?.id) continue;
      users.set(u.id, {
        name: u?.profile?.real_name || u?.real_name || u?.profile?.display_name || u?.name || u.id,
        avatar: u?.profile?.image_72 || u?.profile?.image_48,
      });
    }
  }

  const channels: ParsedChannel[] = channelList
    .filter((c: any) => c?.name)
    .map((c: any) => {
      const prefix = `${root}${c.name}/`;
      const dayFiles = entries
        .filter((e) => e.entryName.startsWith(prefix) && e.entryName.endsWith(".json"))
        .sort((a, b) => a.entryName.localeCompare(b.entryName));
      const messages: any[] = [];
      for (const file of dayFiles) {
        const day = readJson(zip, file.entryName);
        if (Array.isArray(day)) messages.push(...day);
      }
      return { id: String(c.id || c.name), name: String(c.name), purpose: c?.purpose?.value || c?.topic?.value, messages };
    });

  return { channels, users };
}

/** Slack's mrkdwn markup -> plain text Wire can show. */
function slackToText(text: string, users: Map<string, SlackUser>): string {
  return String(text || "")
    .replace(/<@([A-Z0-9]+)(\|[^>]+)?>/g, (_m, id) => `@${users.get(id)?.name || id}`)
    .replace(/<#[A-Z0-9]+\|([^>]+)>/g, "#$1")
    .replace(/<!(here|channel|everyone)>/g, "@$1")
    .replace(/<(https?:[^|>]+)\|([^>]+)>/g, "$2 ($1)")
    .replace(/<(https?:[^>]+)>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .slice(0, BODY_CAP);
}

/** Message subtypes that carry no human content (joins, topic changes, ...). */
function isContentMessage(m: any): boolean {
  if (!m?.ts || !(m?.text || "").trim()) return false;
  return !m.subtype || m.subtype === "file_share" || m.subtype === "thread_broadcast" || m.subtype === "bot_message";
}

async function uniqueChannelName(projectId: string, base: string): Promise<string> {
  const clean = base.replace(/^#/, "").slice(0, 70) || "slack";
  for (let i = 0; i < 20; i++) {
    const candidate = i === 0 ? clean : `${clean}-slack${i === 1 ? "" : `-${i}`}`;
    const taken = await WireConversationModel.exists({ projectId, type: "channel", name: candidate, isDeleted: false });
    if (!taken) return candidate;
  }
  return `${clean}-${Date.now()}`;
}

export async function runSlackExportImport(importId: string, parsed: ParsedSlackExport): Promise<void> {
  const job = await PmxConnectorImportModel.findOne({ _id: importId, isDeleted: false });
  if (!job) return;
  const { heartbeat, finish, addProblem, errorMessage } = importRunner;

  try {
    job.status = "running";
    job.startedAt = job.startedAt || new Date();

    // Busiest channels first, so a plan's channel cap keeps the ones that matter.
    const channels = parsed.channels
      .map((c) => ({ ...c, messages: c.messages.filter(isContentMessage) }))
      .filter((c) => c.messages.length > 0)
      .sort((a, b) => b.messages.length - a.messages.length);
    const emptyChannels = parsed.channels.length - channels.length;
    if (emptyChannels > 0) job.counts.skipped += emptyChannels;

    for (const channel of channels) {
      if (job.counts.fetched >= MAX_MESSAGES) {
        addProblem(job, `Stopped at the ${MAX_MESSAGES.toLocaleString()}-message limit for one import.`);
        break;
      }
      await heartbeat(job, `Importing #${channel.name} — ${job.counts.fetched.toLocaleString()} messages so far`);

      const channelCount = await WireConversationModel.countDocuments({
        projectId: job.projectId, type: "channel", isDeleted: false, isArchived: { $ne: true },
      });
      try {
        await assertCanCreateWireChannel(job.projectId, channelCount);
      } catch (err) {
        const remaining = channels.length - channels.indexOf(channel);
        job.counts.skipped += remaining;
        addProblem(job, `${remaining} channel(s) not imported: ${errorMessage(err)}`);
        break;
      }

      const conv = await WireConversationModel.create({
        projectId: job.projectId,
        type: "channel",
        name: await uniqueChannelName(job.projectId, channel.name),
        description: channel.purpose ? `${channel.purpose} (imported from Slack)` : "Imported from Slack",
        visibility: "public",
        members: [{ userId: job.userId, joinedAt: new Date(), lastReadAt: new Date() }],
        createdBy: job.userId,
        importId: job._id.toString(),
      });
      job.wireConversationIds.push(conv._id.toString());

      // Ids are assigned up front so a reply can point at its thread parent
      // regardless of insert order.
      const room = MAX_MESSAGES - job.counts.fetched;
      const messages = channel.messages
        .sort((a, b) => Number(a.ts) - Number(b.ts))
        .slice(0, room);
      job.counts.skipped += channel.messages.length - messages.length;

      const idByTs = new Map<string, Types.ObjectId>();
      for (const m of messages) idByTs.set(String(m.ts), new Types.ObjectId());
      const replies = new Map<string, number>();
      for (const m of messages) {
        if (m.thread_ts && m.thread_ts !== m.ts && idByTs.has(String(m.thread_ts))) {
          replies.set(String(m.thread_ts), (replies.get(String(m.thread_ts)) || 0) + 1);
        }
      }

      const conversationId = conv._id.toString();
      const docs = messages.map((m) => {
        const at = new Date(Number(m.ts) * 1000);
        const author = m.user ? parsed.users.get(m.user) : undefined;
        const parent = m.thread_ts && m.thread_ts !== m.ts ? idByTs.get(String(m.thread_ts)) : undefined;
        return {
          _id: idByTs.get(String(m.ts))!,
          conversationId,
          projectId: job.projectId,
          senderId: m.user || m.bot_id || "slack",
          body: slackToText(m.text, parsed.users),
          mentions: [],
          attachments: [],
          links: [],
          reactions: [],
          ...(parent ? { parentMessageId: parent.toString() } : {}),
          replyCount: replies.get(String(m.ts)) || 0,
          origin: "slack",
          externalAuthor: {
            name: author?.name || m.user_profile?.real_name || m.username || (m.bot_id ? "Slack app" : "Slack"),
            avatar: author?.avatar,
            externalId: m.user,
          },
          isEdited: !!m.edited,
          isDeleted: false,
          createdAt: at,
          updatedAt: at,
        };
      });

      // Raw driver insert: Mongoose's timestamps would overwrite the
      // original Slack send time with "now".
      for (let i = 0; i < docs.length; i += INSERT_BATCH) {
        try {
          await WireMessageModel.collection.insertMany(docs.slice(i, i + INSERT_BATCH) as any[], { ordered: false });
          job.counts.created += Math.min(INSERT_BATCH, docs.length - i);
        } catch (err) {
          job.counts.failed += 1;
          addProblem(job, `#${channel.name}: some messages could not be saved — ${errorMessage(err)}`);
        }
      }
      job.counts.fetched += docs.length;
    }

    await finish(job);
  } catch (err) {
    job.status = "failed";
    job.phase = "Failed";
    addProblem(job, errorMessage(err));
    await job.save().catch(() => {});
  }
}

/** For the import dialog: what an export contains, before anything is written. */
export function summarizeSlackExport(parsed: ParsedSlackExport) {
  return parsed.channels
    .map((c) => ({ name: c.name, messages: c.messages.filter(isContentMessage).length }))
    .sort((a, b) => b.messages - a.messages);
}
