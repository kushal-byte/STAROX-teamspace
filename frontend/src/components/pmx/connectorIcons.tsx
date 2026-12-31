/**
 * Connector logos — inline SVG, no external deps.
 *
 * Lives here rather than inside pages/Connectors.tsx because the hero
 * constellation on the connectors pop-up renders the same marks; two copies of a
 * brand mark would drift.
 */
import React from "react";

// ── Connector logos — inline SVG, no external deps ─────────────────────────────
// Every logo is a self-contained 24x24 rounded badge with its own brand-ish
// background color, so rows can render <Icon /> directly at a fixed size.
export function Box({ bg, children }: { bg: string; children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" className="h-9 w-9 rounded-lg shrink-0">
      <rect width="24" height="24" rx="6" fill={bg} />
      {children}
    </svg>
  );
}

export function GitHubIcon() {
  return (
    <Box bg="#181717">
      <g transform="translate(4,4) scale(0.667)">
        <path fill="#fff" d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z" />
      </g>
    </Box>
  );
}

export function SlackIcon() {
  return (
    <Box bg="#fff">
      <g transform="translate(3,3) scale(0.75)">
        <path fill="#E01E5A" d="M5.042 15.165a2.528 2.528 0 0 1-2.52 2.523A2.528 2.528 0 0 1 0 15.165a2.527 2.527 0 0 1 2.522-2.52h2.52v2.52zm1.271 0a2.527 2.527 0 0 1 2.521-2.52 2.527 2.527 0 0 1 2.521 2.52v6.313A2.528 2.528 0 0 1 8.834 24a2.528 2.528 0 0 1-2.521-2.522v-6.313z"/>
        <path fill="#36C5F0" d="M8.834 5.042a2.528 2.528 0 0 1-2.521-2.52A2.528 2.528 0 0 1 8.834 0a2.528 2.528 0 0 1 2.521 2.522v2.52H8.834zm0 1.271a2.528 2.528 0 0 1 2.521 2.521 2.528 2.528 0 0 1-2.521 2.521H2.522A2.528 2.528 0 0 1 0 8.834a2.528 2.528 0 0 1 2.522-2.521h6.312z"/>
        <path fill="#2EB67D" d="M18.956 8.834a2.528 2.528 0 0 1 2.522-2.521A2.528 2.528 0 0 1 24 8.834a2.528 2.528 0 0 1-2.522 2.521h-2.522V8.834zm-1.268 0a2.528 2.528 0 0 1-2.523 2.521 2.527 2.527 0 0 1-2.52-2.521V2.522A2.527 2.527 0 0 1 15.165 0a2.528 2.528 0 0 1 2.523 2.522v6.312z"/>
        <path fill="#ECB22E" d="M15.165 18.956a2.528 2.528 0 0 1 2.523 2.522A2.528 2.528 0 0 1 15.165 24a2.527 2.527 0 0 1-2.52-2.522v-2.522h2.52zm0-1.268a2.527 2.527 0 0 1-2.52-2.523 2.526 2.526 0 0 1 2.52-2.52h6.313A2.527 2.527 0 0 1 24 15.165a2.528 2.528 0 0 1-2.522 2.523h-6.313z"/>
      </g>
    </Box>
  );
}

export function DiscordIcon() {
  return (
    <Box bg="#5865F2">
      <ellipse cx="9.5" cy="12.6" rx="1.3" ry="1.6" fill="#fff" />
      <ellipse cx="14.5" cy="12.6" rx="1.3" ry="1.6" fill="#fff" />
      <path d="M7.4 8.6C8.8 7.9 10.4 7.6 12 7.6s3.2.3 4.6 1M7.4 16c1.4.7 3 1 4.6 1s3.2-.3 4.6-1" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" fill="none" />
    </Box>
  );
}

export function TeamsIcon() {
  return (
    <Box bg="#4B53BC">
      <rect x="5" y="7" width="8" height="10" rx="1.6" fill="#fff" />
      <path stroke="#4B53BC" strokeWidth="1.3" strokeLinecap="round" d="M7 9.6h4M9 9.6v5" />
      <circle cx="16.4" cy="8.6" r="2" fill="#fff" opacity="0.85" />
      <path d="M14.6 12h2.8a1.6 1.6 0 0 1 1.6 1.6v2a2.4 2.4 0 0 1-4.4 1.3" fill="#fff" opacity="0.85" />
    </Box>
  );
}

export function JiraIcon() {
  return (
    <Box bg="#fff">
      <path fill="#2684FF" d="M12 3.5l6.6 6.6a1.2 1.2 0 0 1 0 1.8L12 18.5 5.4 11.9a1.2 1.2 0 0 1 0-1.8z" />
      <path fill="#0052CC" d="M12 8.2a3.3 3.3 0 0 1 3.3-3.3L12 3.5 8.7 6.8A3.3 3.3 0 0 1 12 8.2z" />
      <path fill="#0052CC" d="M12 13.8a3.3 3.3 0 0 0-3.3 3.3L12 18.5l3.3-3.3a3.3 3.3 0 0 0-3.3-1.4z" />
    </Box>
  );
}

export function LinearIcon() {
  return (
    <Box bg="#5E6AD2">
      <path fill="#fff" d="M5.2 13.4L10.6 18.8a7 7 0 0 1-5.4-5.4zM5 11.2A7 7 0 0 1 12.8 19L5 11.2zm.5-2.6A7 7 0 0 1 15.4 18.5zM7 6.4A7 7 0 0 1 17.6 17z" />
    </Box>
  );
}

export function AsanaIcon() {
  return (
    <Box bg="#F06A6A">
      <circle cx="12" cy="8" r="2.6" fill="#fff" />
      <circle cx="8" cy="15" r="2.6" fill="#fff" />
      <circle cx="16" cy="15" r="2.6" fill="#fff" />
    </Box>
  );
}

export function ClickUpIcon() {
  return (
    <Box bg="#7B68EE">
      <path fill="#fff" d="M5.6 15.4L12 9l6.4 6.4-1.8 1.8L12 12.6l-4.6 4.6z" />
      <path fill="#fff" opacity="0.7" d="M8 6.6h8l-4 3z" />
    </Box>
  );
}

export function MondayIcon() {
  return (
    <Box bg="#fff">
      <rect x="4.5" y="10" width="15" height="2.6" rx="1.3" fill="#FF3D57" />
      <rect x="4.5" y="14" width="15" height="2.6" rx="1.3" fill="#FFCB00" />
      <rect x="4.5" y="6" width="15" height="2.6" rx="1.3" fill="#00CA72" />
    </Box>
  );
}

export function TrelloIcon() {
  return (
    <Box bg="#0C66E4">
      <rect x="5.5" y="5.5" width="5.4" height="12" rx="1.2" fill="#fff" />
      <rect x="13.1" y="5.5" width="5.4" height="7.4" rx="1.2" fill="#fff" />
    </Box>
  );
}

export function ZoomIcon() {
  return (
    <Box bg="#0B5CFF">
      <rect x="4.6" y="8" width="10" height="8" rx="2" fill="#fff" />
      <path d="M15.4 11l4-2.6v7.2l-4-2.6z" fill="#fff" />
    </Box>
  );
}

export function GoogleMeetIcon() {
  return (
    <Box bg="#fff">
      <path d="M4.5 9.2 7.2 7h6.6v10H7.2L4.5 14.8z" fill="#00AC47" />
      <path d="M4.5 9.2h3v5.6h-3z" fill="#0066DA" />
      <path d="M7.2 7h6.6v3.2H7.2z" fill="#FFBA00" />
      <path d="M7.2 13.8h6.6V17H7.2z" fill="#2684FC" />
      <path d="m13.8 10.3 5.7-3.4v10.2l-5.7-3.4z" fill="#00832D" />
    </Box>
  );
}

export function JitsiIcon() {
  return (
    <Box bg="#1D76BA">
      <circle cx="9" cy="10" r="2" fill="#fff" />
      <circle cx="15" cy="10" r="2" fill="#fff" opacity="0.8" />
      <path d="M6 16.5c.8-1.8 2-2.6 3-2.6s2.2.8 3 2.6M12 16.5c.8-1.8 2-2.6 3-2.6s2.2.8 3 2.6" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" fill="none" />
    </Box>
  );
}


export function GoogleCalendarIcon() {
  return (
    <Box bg="#ffffff">
      <rect x="6" y="6.5" width="12" height="11.5" rx="1.6" fill="none" stroke="#1A73E8" strokeWidth="1.6"/>
      <rect x="6" y="6.5" width="12" height="3" fill="#1A73E8"/>
      <text x="12" y="16.3" textAnchor="middle" fontSize="6" fontWeight="700" fill="#1A73E8" fontFamily="Arial, sans-serif">31</text>
    </Box>
  );
}

export function OutlookCalendarIcon() {
  return (
    <Box bg="#0F6CBD">
      <rect x="6.5" y="7" width="11" height="10.5" rx="1.4" fill="none" stroke="#fff" strokeWidth="1.5"/>
      <path d="M6.5 10h11" stroke="#fff" strokeWidth="1.5"/>
      <path d="M9.5 5.5v2.5M14.5 5.5v2.5" stroke="#fff" strokeWidth="1.5" strokeLinecap="round"/>
    </Box>
  );
}
