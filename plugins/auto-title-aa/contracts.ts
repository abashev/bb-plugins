import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

export const sourceId = z.string().regex(/^(?:automatic|cloud|provider|plugin:[a-z0-9_-]+)$/);
export const sourceContract = defineRpcContract({
  "sources.list": {
    input: z.null(),

    output: z.object({ selected: z.string(), choices: z.array(z.object({ id: z.string(), name: z.string(), status: z.object({ ready: z.boolean(), message: z.string().optional() }) })) }),
  },
  "sources.set": { input: z.object({ source: sourceId }), output: z.object({ selected: z.string() }) },
  "interval.get": { input: z.null(), output: z.object({ interval: z.number().int().positive() }) },
  "interval.set": { input: z.object({ interval: z.number().int().positive().max(1000) }), output: z.object({ interval: z.number().int().positive() }) },
});

const providerPreference = z.object({
  id: z.string(),
  name: z.string(),
  models: z.array(z.object({ id: z.string(), name: z.string() })),
  // The model "Auto" picks now; null when the provider lists no small model.
  auto: z.string().nullable(),
  preferred: z.string().nullable(),
  error: z.string().optional(),
});
export const preferenceContract = defineRpcContract({
  "preferences.list": { input: z.null(), output: z.object({ providers: z.array(providerPreference) }) },
  "preferences.set": {
    input: z.object({ providerId: z.string().min(1), modelId: z.string().min(1).nullable() }),
    output: z.object({ preferred: z.string().nullable() }),
  },
});
export type ProviderPreference = z.infer<typeof providerPreference>;
