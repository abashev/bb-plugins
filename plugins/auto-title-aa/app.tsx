import { useEffect, useState } from "react";
import { definePluginApp, useRpc } from "@get-bb/plugin-sdk/app";
import type { preferenceContract, ProviderPreference, sourceContract } from "./contracts";

const AUTO = "";
const selectStyle = { color: "inherit", background: "var(--background)", border: "1px solid var(--border)", borderRadius: 6, padding: 8 };
const linkStyle = { justifySelf: "start", padding: "4px 0", textDecoration: "underline" } as const;

type Sources = { selected: string; choices: { id: string; name: string; status: { ready: boolean; message?: string } }[] };

function ModelPicker() {
  const rpc = useRpc<typeof sourceContract>();
  const [data, setData] = useState<Sources>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function refresh() {
    setError("");
    try { setData(await rpc.call("sources.list", null)); } catch { setError("Could not load model sources."); }
  }
  useEffect(() => { void refresh(); }, []);
  async function save(source: string) {
    setBusy(true);
    setError("");
    try {
      const result = await rpc.call("sources.set", { source });
      setData((current) => current && { ...current, selected: result.selected });
    } catch { setError("Could not save the model source. Refresh the list and try again."); }
    finally { setBusy(false); }
  }
  const selected = data?.choices.find((choice) => choice.id === data.selected);
  return <div style={{ display: "grid", gap: 8, maxWidth: 420 }}>
    <label htmlFor="auto-title-source">Model source</label>
    <select id="auto-title-source" value={data?.selected ?? ""} disabled={!data || busy} onChange={(event) => void save(event.target.value)}
      style={selectStyle}>
      {!data && <option value="">Loading sources…</option>}
      {data && !selected && <option value={data.selected}>Unavailable source</option>}
      {data?.choices.map(({ id, name, status }) => <option key={id} value={id}>{name}{status.ready ? "" : " (not ready)"}</option>)}
    </select>
    {selected?.status.message && <div>{selected.status.message}</div>}
    {error && <div role="alert">{error}</div>}
    <button type="button" onClick={() => void refresh()} disabled={busy} style={linkStyle}>Refresh sources</button>
  </div>;
}

function PreferredModels() {
  const rpc = useRpc<typeof preferenceContract>();
  const [providers, setProviders] = useState<ProviderPreference[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function refresh() {
    setError("");
    try { setProviders((await rpc.call("preferences.list", null)).providers); } catch { setError("Could not load providers."); }
  }
  useEffect(() => { void refresh(); }, []);
  async function save(providerId: string, value: string) {
    setBusy(true);
    setError("");
    try {
      const { preferred } = await rpc.call("preferences.set", { providerId, modelId: value === AUTO ? null : value });
      setProviders((current) => current?.map((provider) => provider.id === providerId ? { ...provider, preferred } : provider));
    } catch { setError("Could not save the model. Refresh the list and try again."); }
    finally { setBusy(false); }
  }
  return <div style={{ display: "grid", gap: 12, maxWidth: 420 }}>
    {!providers && !error && <div>Loading providers…</div>}
    {providers?.length === 0 && <div>No provider is available.</div>}
    {providers?.map((provider) => {
      const listed = provider.preferred === null || provider.models.some((model) => model.id === provider.preferred);
      return <div key={provider.id} style={{ display: "grid", gap: 4 }}>
        <label htmlFor={`auto-title-model-${provider.id}`}>{provider.name}</label>
        <select id={`auto-title-model-${provider.id}`} value={provider.preferred ?? AUTO} disabled={busy} onChange={(event) => void save(provider.id, event.target.value)} style={selectStyle}>
          <option value={AUTO}>Auto — {provider.auto ?? "no small model"}</option>
          {!listed && <option value={provider.preferred!}>{provider.preferred} (not listed)</option>}
          {provider.models.map(({ id, name }) => <option key={id} value={id}>{name === id ? id : `${name} (${id})`}</option>)}
        </select>
        {provider.error && <div>{provider.error}</div>}
      </div>;
    })}
    {error && <div role="alert">{error}</div>}
    <button type="button" onClick={() => void refresh()} disabled={busy} style={linkStyle}>Refresh providers</button>
  </div>;
}

export default definePluginApp((app) => {
  app.slots.settingsSection({ id: "model-source", title: "Title model", description: "Title checks try the thread's own provider first, then your endpoint, BB Cloud and installed AI plugins. A new thread's first title skips the thread provider.", component: ModelPicker });
  app.slots.settingsSection({ id: "preferred-models", title: "Preferred model", description: "The model title checks use on each provider. Auto picks the first small model (haiku, mini, flash, nano or small). A model the thread's machine does not list falls back to Auto.", component: PreferredModels });
});
