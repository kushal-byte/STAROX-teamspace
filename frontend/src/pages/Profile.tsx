import { motion } from "framer-motion";
import { useState, useEffect, useRef } from "react";
import { 
  User as UserIcon, 
  Mail, 
  Building2, 
  MapPin,
  Link as LinkIcon,
  Camera,
  Save,
  Briefcase,
  AlertCircle,
  CheckCircle,
  Loader2
} from "lucide-react";
import { useAuthStore } from "@/lib/authStore";
import { useUser } from "@clerk/clerk-react";
import { useNavigate } from "react-router-dom";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

const ProfilePage = () => {
  const { user, setUser } = useAuthStore();
  const { user: clerkUser } = useUser();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  const [profile, setProfile] = useState({
    name: "",
    email: "",
    company: "",
    role: "",
    location: "",
    website: "",
    bio: "",
  });

  const [initialProfile, setInitialProfile] = useState<any>(null);
  const [hasChanges, setHasChanges] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const isHydratedRef = useRef(false);

  // Fetch MongoDB user metadata alongside Clerk data
  useEffect(() => {
    const loadProfile = async () => {
      try {
        const token = await (window as any).Clerk?.session?.getToken();
        const res = await fetch(`${API_URL}/users/me`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          const initialData = {
            name: `${data.firstName || ""} ${data.lastName || ""}`.trim() || clerkUser?.fullName || clerkUser?.username || "",
            email: data.email || clerkUser?.primaryEmailAddress?.emailAddress || "",
            company: data.company || "",
            role: data.professionalRole || "",
            location: data.location || "",
            website: data.website || "",
            bio: data.bio || ""
          };
          setProfile(initialData);
          setInitialProfile(initialData);
          isHydratedRef.current = true;
        }
      } catch (err) {
        console.error("Failed to load profile details:", err);
      }
    };

    if (clerkUser && !isHydratedRef.current) {
      loadProfile();
    }
  }, [clerkUser]);

  // Track if changes have been made
  useEffect(() => {
    if (initialProfile) {
      const changed = Object.keys(profile).some(
        (key) => (profile as any)[key] !== (initialProfile as any)[key]
      );
      setHasChanges(changed);
    }
  }, [profile, initialProfile]);

  // Prevent accidental navigation
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasChanges) {
        e.preventDefault();
        e.returnValue = "You have unsaved changes. Are you sure you want to leave?";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasChanges]);

  // Handle avatar photo changes
  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !clerkUser) return;

    try {
      setSavingAvatar(true);
      setErrorMessage("");
      
      const response = await clerkUser.setProfileImage({ file });
      const newAvatarUrl = response.publicUrl;

      // Sync with MongoDB
      const token = await (window as any).Clerk?.session?.getToken();
      await fetch(`${API_URL}/users/me`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ avatar: newAvatarUrl })
      });

      // Sync Zustand store
      if (user) {
        setUser({
          ...user,
          photoURL: newAvatarUrl
        });
      }
    } catch (err: any) {
      console.error("Avatar upload failed:", err);
      setErrorMessage("Failed to update avatar image.");
    } finally {
      setSavingAvatar(false);
    }
  };

  // Save profile changes
  const handleSave = async () => {
    if (!clerkUser) return;
    if (!profile.name.trim()) {
      setErrorMessage("Full Name is required.");
      return;
    }
    if (profile.bio.length > 200) {
      setErrorMessage("Bio cannot exceed 200 characters.");
      return;
    }
    if (profile.website && !/^https?:\/\/[^\s$.?#].[^\s]*$/i.test(profile.website)) {
      setErrorMessage("Please enter a valid website URL (starting with http:// or https://).");
      return;
    }

    try {
      setSaveStatus("saving");
      setErrorMessage("");

      // 1. Update Clerk Name
      const [firstName, ...lastNameParts] = profile.name.trim().split(" ");
      const lastName = lastNameParts.join(" ");
      await clerkUser.update({
        firstName: firstName || "",
        lastName: lastName || ""
      });

      // 2. Update MongoDB Profile Metadata
      const token = await (window as any).Clerk?.session?.getToken();
      const res = await fetch(`${API_URL}/users/me`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          firstName: firstName || "",
          lastName: lastName || "",
          company: profile.company,
          role: profile.role,
          location: profile.location,
          website: profile.website,
          bio: profile.bio
        })
      });

      if (res.ok) {
        const updatedUser = await res.json();
        const savedData = {
          name: `${updatedUser.firstName || ""} ${updatedUser.lastName || ""}`.trim(),
          email: updatedUser.email,
          company: updatedUser.company || "",
          role: updatedUser.professionalRole || "",
          location: updatedUser.location || "",
          website: updatedUser.website || "",
          bio: updatedUser.bio || ""
        };
        setProfile(savedData);
        setInitialProfile(savedData);

        // Sync Zustand store
        if (user) {
          setUser({
            ...user,
            displayName: savedData.name || null,
            photoURL: clerkUser.imageUrl || null,
            role: updatedUser.role || "user"
          });
        }

        setSaveStatus("saved");
        setTimeout(() => setSaveStatus("idle"), 2500);
      } else {
        setSaveStatus("error");
        setErrorMessage("Failed to update profile metadata.");
      }
    } catch (err: any) {
      console.error(err);
      setSaveStatus("error");
      setErrorMessage(err.message || "An error occurred while saving profile changes.");
    }
  };

  const initials = profile.name
    ? profile.name.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2)
    : clerkUser?.primaryEmailAddress?.emailAddress?.[0]?.toUpperCase() ?? "?";

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <main className="flex-grow flex flex-col justify-start max-w-2xl mx-auto w-full px-6 py-12 md:py-16">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="mb-6 self-start rounded-xl border border-border/60 bg-card/50 px-3 py-2 text-xs font-medium text-foreground/85 transition-colors hover:text-foreground"
        >
          Go back
        </button>
        <div className="space-y-2 mb-8 text-center md:text-left">
          <h1 className="text-3xl font-display font-bold text-foreground">Profile</h1>
          <p className="text-muted-foreground text-sm">
            Manage your personal information and account identity.
          </p>
        </div>
        
        <div className="space-y-8">
          {/* Avatar section */}
          <motion.section
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="glass-card p-6"
          >
            <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6">
              <div className="relative shrink-0">
                {clerkUser?.imageUrl ? (
                  <img
                    src={clerkUser.imageUrl}
                    alt={profile.name}
                    className="w-24 h-24 rounded-full object-cover border-2 border-border/80"
                  />
                ) : (
                  <div className="w-24 h-24 rounded-full gradient-starox flex items-center justify-center text-white text-2xl font-display font-bold border-2 border-border/80">
                    {initials}
                  </div>
                )}
                
                <input 
                  type="file" 
                  ref={fileInputRef} 
                  className="hidden" 
                  accept="image/*"
                  onChange={handleAvatarChange}
                  disabled={savingAvatar}
                />

                <button 
                  onClick={() => fileInputRef.current?.click()}
                  disabled={savingAvatar}
                  className="absolute bottom-0 right-0 p-2 rounded-full bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-muted/80 transition-colors shadow-lg"
                  title="Change photo"
                >
                  {savingAvatar ? (
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                  ) : (
                    <Camera className="w-4 h-4" />
                  )}
                </button>
              </div>
              <div className="text-center sm:text-left flex-1 min-w-0">
                <h2 className="text-xl font-bold text-foreground truncate">{profile.name || "Set your name"}</h2>
                <p className="text-sm text-muted-foreground truncate">
                  {profile.role ? profile.role : "No role title"} {profile.company ? `at ${profile.company}` : ""}
                </p>
                <div className="flex flex-wrap justify-center sm:justify-start items-center gap-4 mt-3 text-xs text-muted-foreground">
                  {profile.location && (
                    <span className="flex items-center gap-1.5 bg-muted/40 px-2.5 py-1 rounded-lg border border-border/50">
                      <MapPin className="w-3 h-3 text-primary/70" />
                      {profile.location}
                    </span>
                  )}
                  {profile.website && (
                    <a 
                      href={profile.website} 
                      target="_blank" 
                      rel="noopener noreferrer" 
                      className="flex items-center gap-1.5 bg-muted/40 hover:bg-muted px-2.5 py-1 rounded-lg border border-border/50 text-primary hover:underline transition-all"
                    >
                      <LinkIcon className="w-3 h-3" />
                      Website
                    </a>
                  )}
                </div>
              </div>
            </div>
          </motion.section>

          {/* Personal Info */}
          <motion.section
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="glass-card p-6 space-y-5"
          >
            <h2 className="text-sm font-semibold text-foreground flex items-center gap-2 border-b border-border/50 pb-3">
              <UserIcon className="w-4 h-4 text-primary" />
              Personal Information
            </h2>
            <div className="grid gap-5 md:grid-cols-2">
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Full Name</label>
                <input
                  type="text"
                  value={profile.name}
                  onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                  placeholder="e.g. Robert Miller"
                  className="w-full p-3 rounded-xl bg-muted/30 border border-border/60 hover:border-border text-sm text-foreground focus:outline-none focus:border-primary/50 transition-colors"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/60" />
                  <input
                    type="email"
                    value={profile.email}
                    disabled
                    title="This is the email you sign in with"
                    className="w-full truncate p-3 pl-10 pr-24 rounded-xl bg-muted/10 border border-border/30 text-sm text-muted-foreground/75 cursor-not-allowed"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[9px] font-mono tracking-wider uppercase text-muted-foreground/45 bg-muted/40 border border-border/30 px-1.5 py-0.5 rounded-md select-none">
                    Sign-in email
                  </span>
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Company</label>
                <div className="relative">
                  <Building2 className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/60" />
                  <input
                    type="text"
                    value={profile.company}
                    onChange={(e) => setProfile({ ...profile, company: e.target.value })}
                    placeholder="e.g. Northwind"
                    className="w-full p-3 pl-10 rounded-xl bg-muted/30 border border-border/60 hover:border-border text-sm text-foreground focus:outline-none focus:border-primary/50 transition-colors"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Role</label>
                <div className="relative">
                  <Briefcase className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/60" />
                  <input
                    type="text"
                    value={profile.role}
                    onChange={(e) => setProfile({ ...profile, role: e.target.value })}
                    placeholder="e.g. Principal Product Manager"
                    className="w-full p-3 pl-10 rounded-xl bg-muted/30 border border-border/60 hover:border-border text-sm text-foreground focus:outline-none focus:border-primary/50 transition-colors"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Location</label>
                <div className="relative">
                  <MapPin className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/60" />
                  <input
                    type="text"
                    value={profile.location}
                    onChange={(e) => setProfile({ ...profile, location: e.target.value })}
                    placeholder="e.g. San Francisco, CA"
                    className="w-full p-3 pl-10 rounded-xl bg-muted/30 border border-border/60 hover:border-border text-sm text-foreground focus:outline-none focus:border-primary/50 transition-colors"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Website</label>
                <div className="relative">
                  <LinkIcon className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/60" />
                  <input
                    type="url"
                    value={profile.website}
                    onChange={(e) => setProfile({ ...profile, website: e.target.value })}
                    placeholder="https://example.com"
                    className="w-full p-3 pl-10 rounded-xl bg-muted/30 border border-border/60 hover:border-border text-sm text-foreground focus:outline-none focus:border-primary/50 transition-colors"
                  />
                </div>
              </div>
            </div>
          </motion.section>

          {/* Bio */}
          <motion.section
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            className="glass-card p-6"
          >
            <h2 className="text-sm font-semibold text-foreground mb-4 border-b border-border/50 pb-3">Bio</h2>
            <textarea
              value={profile.bio}
              onChange={(e) => setProfile({ ...profile, bio: e.target.value })}
              rows={4}
              maxLength={200}
              className="w-full p-3 rounded-xl bg-muted/30 border border-border/60 hover:border-border text-sm text-foreground focus:outline-none focus:border-primary/50 resize-none transition-colors"
              placeholder="Tell us about yourself..."
            />
            <div className="flex justify-between items-center mt-2">
              <p className="text-[11px] text-muted-foreground">
                A short description of yourself to display on team workspaces.
              </p>
              <p className="text-xs font-mono text-muted-foreground">
                {profile.bio.length}/200
              </p>
            </div>
          </motion.section>

          {/* Save panel */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.4 }}
            className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-muted/20 border border-border/60 p-4 rounded-xl"
          >
            <div className="flex items-center gap-2">
              {hasChanges && saveStatus === "idle" && (
                <span className="text-xs font-semibold text-amber-400 flex items-center gap-1">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  Unsaved changes
                </span>
              )}
              {saveStatus === "saving" && (
                <span className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                  Saving changes...
                </span>
              )}
              {saveStatus === "saved" && (
                <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1">
                  <CheckCircle className="w-4 h-4 shrink-0" />
                  Changes saved successfully
                </span>
              )}
              {saveStatus === "error" && (
                <span className="text-xs font-semibold text-red-400 flex items-center gap-1">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {errorMessage || "Failed to save profile changes"}
                </span>
              )}
            </div>
            <button
              onClick={handleSave}
              disabled={saveStatus === "saving"}
              className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl gradient-starox text-white text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              Save Changes
            </button>
          </motion.div>
        </div>
      </main>
    </div>
  );
};

export default ProfilePage;
