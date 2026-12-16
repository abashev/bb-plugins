import { useEffect, useState, type ReactNode } from "react";
import { definePluginApp, useRpc } from "@get-bb/plugin-sdk/app";
import type { preferenceContract, ProviderPreference, sourceContract } from "./contracts";
import { Button } from "./components/ui/button";
import { Icon } from "./components/ui/icon";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./components/ui/select";
import { SETTINGS_INLINE_SELECT_CLASS, SettingsList, SettingsListItem, SettingsListMessage } from "./components/ui/settings-section";
import { cn } from "./lib/utils";

// Radix Select needs a non-empty value; no provider lists a model with this id.
const AUTO = "__auto__";
const INTERVALS = [1, 3, 5, 10, 15, 20, 30, 50];

type Source = { id: string; name: string; status: { ready: boolean; message?: string } };
type Loaded = { selected: string; sources: Source[]; interval: number; providers: ProviderPreference[] };

function InlineSelect({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return <Select value={value} onValueChange={onChange}>
    <SelectTrigger className={SETTINGS_INLINE_SELECT_CLASS} aria-label={label}><SelectValue /></SelectTrigger>
    <SelectContent align="end">{children}</SelectContent>
  </Select>;
}

function Configuration() {
  const sources = useRpc<typeof sourceContract>();
  const preferences = useRpc<typeof preferenceContract>();
  const [data, setData] = useState<Loaded>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const [list, interval, models] = await Promise.all([
        sources.call("sources.list", null),
        sources.call("interval.get", null),
        preferences.call("preferences.list", null),
      ]);
      setData({ selected: list.selected, sources: list.choices, interval: interval.interval, providers: models.providers });
    } catch { setError("Could not load the settings. Refresh to try again."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);

  async function save(work: () => Promise<(current: Loaded) => Loaded>) {
    setError("");
    try {
      const update = await work();
      setData((current) => current && update(current));
    } catch { setError("Could not save the change. Refresh and try again."); }
  }
  const setSource = (source: string) => save(async () => {
    const { selected } = await sources.call("sources.set", { source });
    return (current) => ({ ...current, selected });
  });
  const setInterval = (value: string) => save(async () => {
    const { interval } = await sources.call("interval.set", { interval: Number(value) });
    return (current) => ({ ...current, interval });
  });
  const setModel = (providerId: string, value: string) => save(async () => {
    const { preferred } = await preferences.call("preferences.set", { providerId, modelId: value === AUTO ? null : value });
    return (current) => ({ ...current, providers: current.providers.map((provider) => provider.id === providerId ? { ...provider, preferred } : provider) });
  });

  const refresh = <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading}>
    <Icon name="auto-title-aa/refresh" className={cn(loading && "animate-spin")} aria-hidden />
    Refresh
  </Button>;

  if (!data) {
    return <SettingsList>
      {error ? <SettingsListItem title="Settings" error={error} control={refresh} /> : <SettingsListMessage>Loading settings…</SettingsListMessage>}
    </SettingsList>;
  }
  const source = data.sources.find(({ id }) => id === data.selected);
  const intervals = INTERVALS.includes(data.interval) ? INTERVALS : [...INTERVALS, data.interval].sort((a, b) => a - b);
  return <SettingsList dividers={false}>
    {error && <SettingsListMessage tone="error">{error}</SettingsListMessage>}
    <SettingsListItem
      title="Model source"
      description="Automatic tries the thread provider for checks and matched regenerations, then BB Cloud and compatible plugins. First titles skip the thread provider."
      error={source && !source.status.ready ? source.status.message ?? "Not ready" : undefined}
      control={<InlineSelect label="Model source" value={data.selected} onChange={(value) => void setSource(value)}>
        {!source && <SelectItem value={data.selected}>Unavailable source</SelectItem>}
        {data.sources.map(({ id, name, status }) => <SelectItem key={id} value={id}>{name}{status.ready ? "" : " (not ready)"}</SelectItem>)}
      </InlineSelect>}
    />
    <SettingsListItem
      title="Human messages per title check"
      description="The first check runs after the first message, then one every this many."
      control={<InlineSelect label="Human messages per title check" value={String(data.interval)} onChange={(value) => void setInterval(value)}>
        {intervals.map((count) => <SelectItem key={count} value={String(count)}>{count}</SelectItem>)}
      </InlineSelect>}
    />
    <SettingsListItem
      title="Preferred model"
      description="The model title checks use on each provider. Auto recognizes small models including Codex Luna and Claude Haiku."
      control={refresh}
    >
      {data.providers.length === 0 && <SettingsListMessage>No provider is available.</SettingsListMessage>}
      {data.providers.map((provider) => {
        const listed = provider.preferred === null || provider.models.some(({ id }) => id === provider.preferred);
        return <SettingsListItem
          key={provider.id}
          title={provider.name}
          error={provider.error}
          control={<InlineSelect label={`${provider.name} model`} value={provider.preferred ?? AUTO} onChange={(value) => void setModel(provider.id, value)}>
            <SelectItem value={AUTO}>Auto — {provider.auto === null ? "no small model" : provider.models.find(({ id }) => id === provider.auto)?.name ?? provider.auto}</SelectItem>
            {!listed && <SelectItem value={provider.preferred!}>{provider.preferred} (not listed)</SelectItem>}
            {provider.models.map(({ id, name }) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
          </InlineSelect>}
        />;
      })}
    </SettingsListItem>
  </SettingsList>;
}

export default definePluginApp((app) => {
  // bb heads the plugin's settings with "Configuration" itself.
  app.slots.settingsSection({ id: "configuration", component: Configuration });
});
