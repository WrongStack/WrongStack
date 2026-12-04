# `wstack providers` · `wstack models`

Both commands read the models.dev-backed catalog plus the user's saved provider/model overrides.

## `wstack providers`

| Command | Effect |
|---|---|
| `wstack providers` | List supported provider families and whether a known credential environment variable is present. |
| `wstack providers --all` | Include the broader family set, including unsupported catalog entries. |
| `wstack providers --unsupported` | Show only providers that need an additional implementation/plugin. |

The footer reports the currently configured provider and model. This is a catalog view, not merely a list of entries saved in `config.json`.

## `wstack models`

### Catalog listing

```text
wstack models                         # configured provider
wstack models <provider>
wstack models <provider> --search <term>
wstack models <provider> --page N --per-page N
wstack models refresh
```

Listing resolves configured provider aliases, applies the user's visibility list, and shows context, pricing, and capability hints. `refresh` fetches and rewrites the models.dev cache.

The `xai` preset additionally performs authenticated account discovery against
xAI's `/v1/language-models` endpoint at boot. An explicit user visibility list
still wins; otherwise the models available to that API key become the session
list, with a cached result used during temporary network failures.

### Catalog composition and provenance

WrongStack exposes one in-memory catalog assembled in precedence order:

1. models.dev base catalog
2. WrongStack's curated `packages/cli/data/providers.json` overlay
3. runtime provider discovery
4. user `models` / `customModels` configuration

Each effective model carries provenance (`primary`, contributing `sources`, and
for live discovery `observedAt`). Provider discovery can declare its snapshot
authoritative; in that case models absent from the snapshot are removed from
that provider's effective catalog, and the constraint survives models.dev
refreshes. Explicit user model ids remain additive so a deliberate custom or
forward-compatible model can still be selected.

Custom providers can opt into the same behavior with
`autoDiscoverModels: true`, optionally setting `modelDiscoveryPath` (default
`models`) and `modelDiscoveryAuthoritative: true`.

### Visibility controls

| Command | Effect |
|---|---|
| `wstack models hide <provider> <model>` | Remove a catalog model from that provider's visible list. |
| `wstack models show <provider> <model>` | Restore a model to the visible list. |
| `wstack models hidden [provider]` | List hidden catalog models (defaults to the configured provider). |
| `wstack models reset <provider>` | Remove the custom visibility list so catalog defaults apply. |

### Custom model definitions

| Command | Effect |
|---|---|
| `wstack models add <modelId> [flags]` | Add or override a custom model definition. |
| `wstack models remove <modelId>` | Remove a custom definition. |
| `wstack models list` | List custom definitions. |
| `wstack models caps [provider] [model]` | Show resolved capabilities; `capabilities` is an alias for `caps`. |
| `wstack models reset <provider> <model>` | Reset a model's overrides back to the models.dev catalog values (drops the `customModels` entry). |

`models add` accepts provider/name, context/output limits, pricing, and capability flags including `--tools`/`--no-tools`, vision, reasoning, attachment, and temperature controls. Run `wstack models add --help` for the exact current flags.

#### Catalog reads are cache-first

The workflows that add or inspect a custom or extra model — `models caps`, the model list, `models hide/show/hidden`, and the provider editor's model form (catalog reference values for add/edit/reset) — read the models.dev catalog from its on-disk cache. They do not force a network fetch: a short-lived CLI process used to re-download the full catalog on its first registry read, so adding one model paid a network round-trip (and an offline machine paid the fetch timeout). With no usable cache the first read still fetches, and a failed fetch degrades to "not in catalog" instead of failing the command. `models refresh` remains the explicit way to update the cache; the model list reports its age.

#### Full models.dev schema support (ME-2/ME-5)

Custom model definitions now carry the complete models.dev schema, not just name + capabilities. Each definition is stored under `customModels[modelId]` and can include:

- `limit.context` / `limit.output` / `limit.input` — token limits
- `cost.input` / `cost.output` / `cost.cache_read` / `cost.cache_write` — pricing per 1M tokens
- `modalities.input[]` / `modalities.output[]` — plain string arrays (`"text"`, `"image"`, `"audio"`, `"video"`, `"pdf"`)
- `tool_call`, `reasoning`, `temperature`, `attachment`, `structured_output`, `open_weights` — capability flags
- `knowledge`, `release_date`, `last_updated` — metadata dates
- `description`, `family` — identity

**Delta storage:** when a model exists in the models.dev catalog, only the fields you override are stored; untouched fields resolve from the live catalog at runtime. **Custom (non-catalog) models** store the full object. **Reset** (`models reset`) drops the `customModels` entry so catalog defaults apply again.

**Precedence** (highest wins): top-level `config.models` → `providers.<id>.customModels` (incl. inline `models[]` objects, normalized at load) → models.dev catalog → wire-family defaults.

## Code reference

- `packages/cli/src/subcommands/handlers/providers-models.ts`
- `packages/core/src/models/models-registry.ts`
- `packages/cli/src/provider-helpers.ts` — visibility resolution
