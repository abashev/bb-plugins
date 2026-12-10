// bb-plugin-claude-profiles-aa — the Settings section (accounts and defaults),
// a "Claude account" thread menu with a consent dialog for started threads,
// a Thread Info row, and an account picker in the new-thread composer. All
// read over RPC and refetch on the server's "claude-profiles-aa-changed" signal.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  definePluginApp,
  experimental_DetailRow as DetailRow,
  experimental_THREAD_ACTION_GROUPS,
  experimental_THREAD_INFO_ROW_GROUPS,
  useComposer,
  useRealtime,
  useRpc,
  useSdk,
  type ExperimentalThreadInfoProps,
  type PluginThreadActionDataInput,
} from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "./server";
import type { Profile, ThreadChoice } from "./resolve";
import { usageLine, type LoginStatus } from "./usage";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Checkbox } from "@/components/ui/checkbox";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  SettingsList,
  SettingsListAction,
  SettingsListItem,
  SettingsListMessage,
} from "@/components/ui/settings-section";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

// Must match server.ts (a value import would bundle the server).
const ACCOUNTS_CHANGED = "claude-profiles-aa-changed";
const SYSTEM_PROFILE = "system";
const SYSTEM_LABEL = "Machine login";
const MACHINE_PROFILE = { id: SYSTEM_PROFILE, label: SYSTEM_LABEL, configDir: null, hasToken: false } as Profile;

/** "Console (API key)": the label with the account's kind, for pickers. */
const profileLabel = (profile: Profile) =>
  profile.apiKey ? `${profile.label} (API key)` : profile.label;

type Accounts = {
  profiles: Profile[];
  globalDefault: string | null;
  projectDefaults: Record<string, string>;
  status: Record<string, LoginStatus & { checkedAt: number }>;
};
// Must match STATUS_TTL_MS in server.ts.
const STATUS_TTL_MS = 3 * 60_000;
type HostCheck = {
  hostId: string;
  hostName: string;
  ok: boolean;
  configDir: string | null;
  email: string | null;
  error: string | null;
  login: LoginStatus | null;
};

const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/** The picker's second line: "37% of 5h · resets 14:00", or why the login fails. */
function statusText(accounts: Accounts | null, profileId: string): string | null {
  const status = accounts?.status[profileId];
  if (status === undefined) return null;
  if (status.verified === "rejected") return "Revoked or expired";
  const fiveHour = status.usage?.find((w) => w.window === "5h");
  return fiveHour ? usageLine(fiveHour) : null;
}

function labelOf(accounts: Accounts | null, profileId: string | null | undefined): string {
  if (!profileId || profileId === SYSTEM_PROFILE) return SYSTEM_LABEL;
  const profile = accounts?.profiles.find((p) => p.id === profileId);
  return profile ? profileLabel(profile) : `${profileId} (removed)`;
}

const SOURCE_LABEL: Record<ThreadChoice["source"], string> = {
  thread: "chosen for this thread",
  "new-thread": "chosen at start",
  fork: "from the forked thread",
  owner: "from the thread it helps",
  project: "project default",
  global: "global default",
  system: "no default set",
};

function useAccounts() {
  const rpc = useRpc<typeof rpcContract>();
  const [accounts, setAccounts] = useState<Accounts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refetch = useCallback(() => {
    rpc.call("accounts_list", null).then(
      (result) => {
        setAccounts(result);
        setError(null);
      },
      (cause: unknown) => setError(message(cause)),
    );
  }, [rpc]);
  useEffect(refetch, [refetch]);
  useRealtime(ACCOUNTS_CHANGED, refetch);
  return { rpc, accounts, error, refetch };
}

function useThreadChoices(threadIds: readonly string[]) {
  const rpc = useRpc<typeof rpcContract>();
  const [choices, setChoices] = useState<Record<string, ThreadChoice>>({});
  const key = threadIds.join(",");
  const refetch = useCallback(() => {
    if (key === "") return;
    rpc.call("accounts_threads", { threadIds: key.split(",") }).then(
      (result) => setChoices(result.threads),
      () => undefined,
    );
  }, [rpc, key]);
  useEffect(refetch, [refetch]);
  useRealtime(ACCOUNTS_CHANGED, refetch);
  return choices;
}

function AccountSelect({
  accounts,
  value,
  onChange,
  defaultId,
  className,
  ariaLabel,
  inline = false,
}: {
  accounts: Accounts | null;
  value: string | null;
  onChange: (value: string | null) => void;
  /** What null resolves to. Its item reads "… (default)" and picks null, so the value keeps following the default. */
  defaultId: string;
  className?: string;
  ariaLabel: string;
  /** A borderless trigger for a settings row, like bb's inline selects. */
  inline?: boolean;
}) {
  const accountIds = [SYSTEM_PROFILE, ...(accounts?.profiles ?? []).map((p) => p.id)];
  // A removed default still gets its item, so null always has one.
  if (!accountIds.includes(defaultId)) accountIds.unshift(defaultId);
  const rpc = useRpc<typeof rpcContract>();
  const options = accountIds.map((id) => ({
    id: id === defaultId ? null : id,
    label: id === defaultId ? `${labelOf(accounts, id)} (default)` : labelOf(accounts, id),
    status: statusText(accounts, id),
  }));
  const current = options.find((option) => option.id === value) ?? options.find((option) => option.id === null);
  return (
    // Usage is refreshed only while someone is looking at it.
    <DropdownMenu onOpenChange={(open) => open && void rpc.call("accounts_refresh_status", null).catch(() => undefined)}>
      <DropdownMenuTrigger
        aria-label={ariaLabel}
        className={cn(
          inline
            ? "inline-flex h-8 min-w-0 items-center gap-1.5 rounded-md border border-transparent px-2 text-sm text-foreground outline-none transition-colors hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-ring data-[state=open]:bg-state-hover"
            : "inline-flex h-8 min-w-0 items-center gap-1 rounded-md border border-input bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring",
          className,
        )}
      >
        <span className="truncate">{current?.label}</span>
        {inline ? (
          <Icon name="ChevronDown" className="size-4 shrink-0 opacity-50" />
        ) : (
          <Icon name="claude-profiles-aa/chevron-down" className="size-3 shrink-0 opacity-60" />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={inline ? "end" : "start"} mobileTitle={ariaLabel}>
        {options.map((option) => (
          <DropdownMenuItem key={option.id ?? ""} onSelect={() => onChange(option.id)}>
            <Icon
              name="claude-profiles-aa/check"
              className={cn("size-3.5", option === current ? "opacity-100" : "opacity-0")}
            />
            <span className="flex min-w-0 flex-col">
              <span>{option.label}</span>
              {option.status !== null ? (
                <span className="text-xs text-muted-foreground">{option.status}</span>
              ) : null}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ---- Consent for switching a started thread -------------------------------

type PendingSwitch = { threadId: string; profileId: string; fromLabel: string; toLabel: string };
let pendingSwitch: PendingSwitch | null = null;
const switchListeners = new Set<() => void>();
function setPendingSwitch(next: PendingSwitch | null) {
  pendingSwitch = next;
  for (const listener of switchListeners) listener();
}
function subscribeSwitch(listener: () => void) {
  switchListeners.add(listener);
  return () => switchListeners.delete(listener);
}

function SwitchConsentDialog() {
  const rpc = useRpc<typeof rpcContract>();
  const request = useSyncExternalStore(subscribeSwitch, () => pendingSwitch);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setPendingSwitch(null);
    setError(null);
  };
  const confirm = async () => {
    if (request === null) return;
    setBusy(true);
    try {
      await rpc.call("accounts_switch", {
        threadId: request.threadId,
        profileId: request.profileId,
        confirm: true,
      });
      close();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={request !== null} onOpenChange={(open) => (open ? undefined : close())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Switch this thread to {request?.toLabel}?</DialogTitle>
          <DialogDescription>
            This conversation started on {request?.fromLabel}. bb copies its transcript into{" "}
            {request?.toLabel}&apos;s Claude folder so the conversation can continue there. The
            next turn runs on {request?.toLabel}, and its usage counts against that account.
          </DialogDescription>
        </DialogHeader>
        {error !== null ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={confirm} disabled={busy}>
            {busy ? "Switching…" : "Copy and switch"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---- Thread menu and Info row ----------------------------------------------

function useThreadActionData({ threadIds }: PluginThreadActionDataInput) {
  const { rpc, accounts } = useAccounts();
  const choices = useThreadChoices(threadIds);
  return { rpc, accounts, choices };
}

function ThreadAccountRow({ threadId }: ExperimentalThreadInfoProps) {
  const { accounts } = useAccounts();
  const choice = useThreadChoices([threadId])[threadId];
  if (choice === undefined || accounts === null) return null;
  if (accounts.profiles.length === 0 && choice.profileId === SYSTEM_PROFILE) return null;
  return (
    <DetailRow label="Claude account" icon="claude-profiles-aa/accounts">
      {labelOf(accounts, choice.profileId)}{" "}
      <span className="text-muted-foreground">({SOURCE_LABEL[choice.source]})</span>
    </DetailRow>
  );
}

// ---- New-thread composer picker --------------------------------------------

function NewThreadAccountPicker() {
  const composer = useComposer();
  const projectId = composer.scope.kind === "new-thread" ? composer.scope.projectId : null;
  const providerId = composer.selection?.providerId;
  const { rpc, accounts } = useAccounts();
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    setPicked(null);
    if (projectId === null) return;
    rpc.call("accounts_get_pending", { projectId }).then((r) => setPicked(r.profileId), () => undefined);
  }, [rpc, projectId]);
  // Re-arm the pick before it expires while the composer stays open.
  useEffect(() => {
    if (projectId === null || picked === null) return;
    const timer = setInterval(() => {
      void rpc.call("accounts_set_pending", { projectId, profileId: picked });
    }, 60_000);
    return () => clearInterval(timer);
  }, [rpc, projectId, picked]);
  if (projectId === null || accounts === null || accounts.profiles.length === 0) return null;
  if (providerId !== undefined && providerId !== "claude-code") return null;
  const projectDefault = accounts.projectDefaults[projectId] ?? accounts.globalDefault;
  const choose = (profileId: string | null) => {
    setPicked(profileId);
    void rpc.call("accounts_set_pending", { projectId, profileId });
  };
  return (
    <span className="inline-flex items-center gap-1">
      <Icon name="claude-profiles-aa/accounts" className="size-3.5 text-muted-foreground" />
      <AccountSelect
        ariaLabel="Claude account for this thread"
        accounts={accounts}
        value={picked}
        onChange={choose}
        defaultId={projectDefault ?? SYSTEM_PROFILE}
        className="h-7 max-w-44 border-transparent bg-transparent text-xs text-muted-foreground hover:text-foreground"
      />
      {picked !== null && picked !== (accounts.projectDefaults[projectId] ?? null) ? (
        <button
          type="button"
          title="Make this the project's default account"
          className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          onClick={() => {
            void rpc.call("accounts_set_default", { projectId, profileId: picked });
            choose(null);
          }}
        >
          Set as default
        </button>
      ) : null}
    </span>
  );
}

// ---- Settings ---------------------------------------------------------------

/** One machine's login for an account: status, machine, email and plan, then usage. */
function HostCheckItem({ check, loginCommand }: { check: HostCheck; loginCommand: string | null }) {
  const usage = (check.login?.usage ?? []).map((w) => usageLine(w));
  const note = check.ok && check.login?.verified === "unknown" ? check.login.note : null;
  const details = [...usage, note].filter(Boolean).join(" · ");
  const failure = check.ok ? null : check.login?.verified === "rejected" ? `Revoked or expired: ${check.error}` : check.error;
  return (
    <SettingsListItem
      leading={
        <Icon
          name={check.ok ? "CircleCheck" : "CircleAlert"}
          className={cn("size-3.5", check.ok ? "text-muted-foreground" : "text-destructive")}
        />
      }
      title={check.hostName}
      meta={check.ok ? [check.email ?? "ready", check.login?.plan ?? null] : []}
      description={
        check.ok
          ? details || undefined
          : loginCommand
            ? <code className="font-mono">{loginCommand}</code>
            : undefined
      }
      error={failure ?? undefined}
    />
  );
}

function ProfileForm({ initial, onDone }: { initial: Profile | null; onDone: () => void }) {
  const rpc = useRpc<typeof rpcContract>();
  const [label, setLabel] = useState(initial?.label ?? "");
  const [configDir, setConfigDir] = useState(initial?.configDir ?? "");
  const [token, setToken] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [clearToken, setClearToken] = useState(false);
  // null: follow the default (resolve.ts showsUsage): shown unless a token or API key is stored.
  const [showUsage, setShowUsage] = useState<boolean | null>(initial?.showUsage ?? null);
  const willHaveToken = token.trim() !== "" || apiKey.trim() !== "" || (initial?.hasToken === true && !clearToken);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await rpc.call("accounts_save", {
        ...(initial ? { id: initial.id } : {}),
        label,
        configDir: configDir.trim() === "" ? null : configDir.trim(),
        ...(token.trim() !== "" ? { token: token.trim() } : clearToken ? { token: null } : {}),
        ...(apiKey.trim() !== "" ? { apiKey: apiKey.trim() } : {}),
        ...(showUsage !== null ? { showUsage } : {}),
      });
      onDone();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setSaving(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <DialogHeader>
        <DialogTitle>{initial ? `Edit ${initial.label}` : "Add account"}</DialogTitle>
        <DialogDescription>
          A Claude config folder logged in with /login, a setup-token, or a Console API key.
        </DialogDescription>
      </DialogHeader>
      <Field id="cp-label" label="Name">
        <Input id="cp-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Work" required />
      </Field>
      <Field
        id="cp-config-dir"
        label="Config folder (CLAUDE_CONFIG_DIR)"
        hint="On each machine that runs threads, e.g. ~/.claude-work. Leave empty for a token or API key only account."
      >
        <Input id="cp-config-dir" value={configDir} onChange={(e) => setConfigDir(e.target.value)} placeholder="~/.claude-work" />
      </Field>
      <Field
        id="cp-token"
        label="OAuth token (optional)"
        hint={initial?.hasToken && !initial.apiKey ? "A token is stored. Paste a new one to replace it." : "For a Pro/Max subscription: the sk-ant-oat01- token `claude setup-token` prints in the terminal (not the browser code). Stored on the bb server, never shown again."}
      >
        <Input id="cp-token" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
      </Field>
      <Field
        id="cp-api-key"
        label="Console API key (optional, instead of a token)"
        hint={initial?.apiKey ? "An API key is stored. Paste a new one to replace it." : "Billed per token to a Console org: an sk-ant-api03- key from console.anthropic.com. Stored on the bb server, never shown again."}
      >
        <Input id="cp-api-key" type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
      </Field>
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="cp-show-usage" className="font-normal">Show in Provider usage</Label>
        <Switch id="cp-show-usage" checked={showUsage ?? !willHaveToken} onCheckedChange={setShowUsage} />
      </div>
      {initial?.hasToken ? (
        <div className="flex items-center gap-2">
          <Checkbox id="cp-clear-token" checked={clearToken} onCheckedChange={(checked) => setClearToken(checked === true)} />
          <Label htmlFor="cp-clear-token" className="font-normal">
            Remove the stored {initial.apiKey ? "API key" : "token"}
          </Label>
        </div>
      ) : null}
      {error !== null ? (
        <p role="alert" className="text-sm text-destructive-text">
          {error}
        </p>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  );
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? <p className="text-xs leading-snug text-subtle-foreground/75">{hint}</p> : null}
    </div>
  );
}

function ProfileDialog({ editing, onClose }: { editing: Profile | "new" | null; onClose: () => void }) {
  return (
    <Dialog open={editing !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        {editing !== null ? (
          <ProfileForm
            key={editing === "new" ? "new" : editing.id}
            initial={editing === "new" ? null : editing}
            onDone={onClose}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** An icon-only button: the tooltip shows its action, the aria-label names it fully. */
function IconAction({
  tooltip,
  label,
  className,
  ...props
}: { tooltip: string; label: string; className?: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon" className={cn("size-7", className)} aria-label={label} {...props} />
        </TooltipTrigger>
        <TooltipContent>{tooltip}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function ProfileItem({ profile, meta, onEdit }: { profile: Profile; meta: (string | null)[]; onEdit?: () => void }) {
  const rpc = useRpc<typeof rpcContract>();
  const [checks, setChecks] = useState<HostCheck[] | null>(null);
  const [checking, setChecking] = useState(false);
  const check = useCallback(() => {
    setChecking(true);
    rpc
      .call("accounts_check", { id: profile.id })
      .then(
        (result) => setChecks(result.hosts),
        (cause: unknown) =>
          setChecks([{ hostId: "-", hostName: "Check failed", ok: false, configDir: null, email: null, error: message(cause), login: null }]),
      )
      .finally(() => setChecking(false));
  }, [rpc, profile.id]);
  // Live while the row is on screen: check now, then again as the cache goes stale.
  useEffect(() => {
    check();
    const timer = setInterval(check, STATUS_TTL_MS);
    return () => clearInterval(timer);
  }, [check]);
  const loginCommand = profile.configDir ? `CLAUDE_CONFIG_DIR=${profile.configDir} claude   # then /login` : null;
  return (
    <SettingsListItem
      title={profile.label}
      meta={meta}
      control={
        <>
          <IconAction tooltip="Check again" label={`Check ${profile.label} again`} onClick={check} disabled={checking}>
            <Icon name="claude-profiles-aa/refresh" className={cn("size-4", checking && "animate-spin")} />
          </IconAction>
          {onEdit ? (
            <>
              <IconAction tooltip="Edit" label={`Edit ${profile.label}`} onClick={onEdit}>
                <Icon name="claude-profiles-aa/edit" className="size-4" />
              </IconAction>
              <IconAction
                tooltip="Delete"
                label={`Delete ${profile.label}`}
                className="text-muted-foreground hover:text-destructive"
                onClick={() => void rpc.call("accounts_remove", { id: profile.id })}
              >
                <Icon name="Trash2" className="size-4" />
              </IconAction>
            </>
          ) : null}
        </>
      }
    >
      {checks === null ? (
        <SettingsListMessage>Checking…</SettingsListMessage>
      ) : (
        checks.map((hostCheck) => <HostCheckItem key={hostCheck.hostId} check={hostCheck} loginCommand={loginCommand} />)
      )}
    </SettingsListItem>
  );
}

function useProjects() {
  const sdk = useSdk();
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    sdk.projects.list().then(
      (list) => setProjects(list.map((p) => ({ id: p.id, name: p.name }))),
      () => undefined,
    );
  }, [sdk]);
  return projects;
}

const kindOf = (profile: Profile) => (profile.hasToken ? (profile.apiKey ? "API key" : "token") : null);

function SettingsSection() {
  const { rpc, accounts, error } = useAccounts();
  const projects = useProjects();
  const [editing, setEditing] = useState<Profile | "new" | null>(null);
  const sortedProfiles = useMemo(
    () => [...(accounts?.profiles ?? [])].sort((a, b) => a.label.localeCompare(b.label)),
    [accounts],
  );
  if (error !== null || accounts === null) {
    return (
      <SettingsList>
        <SettingsListMessage tone={error !== null ? "error" : "muted"}>{error ?? "Loading…"}</SettingsListMessage>
      </SettingsList>
    );
  }
  return (
    <div className="space-y-6">
      <SettingsList
        title="Accounts"
        description="Claude Code logins this bb can use, checked on every machine that runs threads."
        dividers={false}
      >
        {/* The machine's own `claude /login`: checked like an account, but not editable here. */}
        <ProfileItem profile={MACHINE_PROFILE} meta={["Claude Code's own login"]} />
        {sortedProfiles.map((profile) => (
          <ProfileItem
            key={profile.id}
            profile={profile}
            meta={[profile.configDir, kindOf(profile)]}
            onEdit={() => setEditing(profile)}
          />
        ))}
        <SettingsListAction onClick={() => setEditing("new")}>Add account</SettingsListAction>
      </SettingsList>
      <SettingsList
        title="Defaults"
        description="A new thread is pinned to its account on its first run, so changing a default affects only threads started afterwards."
        dividers={false}
      >
        <SettingsListItem
          title="All projects"
          control={
            <AccountSelect
              inline
              ariaLabel="Global default account"
              accounts={accounts}
              value={accounts.globalDefault}
              defaultId={SYSTEM_PROFILE}
              onChange={(profileId) => void rpc.call("accounts_set_default", { projectId: null, profileId })}
            />
          }
        >
          {projects.length === 0
            ? undefined
            : projects.map((project) => (
                <SettingsListItem
                  key={project.id}
                  title={project.name}
                  control={
                    <AccountSelect
                      inline
                      ariaLabel={`Default account for ${project.name}`}
                      accounts={accounts}
                      value={accounts.projectDefaults[project.id] ?? null}
                      defaultId={accounts.globalDefault ?? SYSTEM_PROFILE}
                      onChange={(profileId) => void rpc.call("accounts_set_default", { projectId: project.id, profileId })}
                    />
                  }
                />
              ))}
        </SettingsListItem>
      </SettingsList>
      <ProfileDialog editing={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

export default definePluginApp((app) => {
  // bb heads the plugin's settings with "Configuration" itself.
  app.slots.settingsSection({ id: "accounts", component: SettingsSection });
  app.slots.experimental_appOverlay({ id: "switch-consent", component: SwitchConsentDialog });
  app.slots.experimental_threadInfoRow({
    id: "claude-account",
    group: experimental_THREAD_INFO_ROW_GROUPS.thread,
    component: ThreadAccountRow,
  });
  app.slots.experimental_threadAction({
    id: "claude-account",
    title: "Claude account",
    icon: "claude-profiles-aa/accounts",
    group: experimental_THREAD_ACTION_GROUPS.settings,
    order: 100,
    useData: useThreadActionData,
    item: ({ thread, data }) => {
      const { rpc, accounts, choices } = data;
      if (accounts === null || accounts.profiles.length === 0) return null;
      const current = choices[thread.id]?.profileId ?? null;
      const options = [{ id: SYSTEM_PROFILE }, ...accounts.profiles].map(({ id }) => ({ id, label: labelOf(accounts, id) }));
      return {
        label: "Claude account",
        detail: current === null ? "Not started" : labelOf(accounts, current),
        icon: "claude-profiles-aa/accounts",
        choices: {
          items: options.map((option) => ({
            id: option.id,
            label: [option.label, statusText(accounts, option.id)].filter(Boolean).join(" · "),
            selected: option.id === current,
          })),
          hint: "A started conversation is copied to the new account after you confirm.",
        },
        run: async ({ value }) => {
          if (value === undefined || value === current) return;
          const result = await rpc.call("accounts_switch", {
            threadId: thread.id,
            profileId: value,
            confirm: false,
          });
          if (result.status === "needs-confirm") {
            setPendingSwitch({
              threadId: thread.id,
              profileId: value,
              fromLabel: labelOf(accounts, current),
              toLabel: labelOf(accounts, value),
            });
          }
        },
      };
    },
  });
  app.composer.customize({
    id: "claude-account",
    scopes: ["new-thread"],
    actions: [{ id: "account", component: NewThreadAccountPicker }],
  });
});
