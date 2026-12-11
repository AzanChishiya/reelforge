import { useState } from 'react'
import { usePageMeta } from '@/lib/seo'
import { validateManifest, MANIFEST_FILENAMES, SDK_VERSION } from '@/lib/manifest'
import { PageHeader } from '@/components/AppShell'
import { Badge, Button, Card, EmptyState, Tabs, Textarea, useToast } from '@/components/ui'
import { Icon } from '@/components/Icon'

const SAMPLE_MANIFEST = `{
  "id": "dev.example.my-source",
  "name": "My Source",
  "description": "A short description of the media this extension provides.",
  "version": "1.0.0",
  "author": "Your name",
  "license": "MIT",
  "entry": "extension.js",
  "sdkVersion": "1.0",
  "categories": ["movie", "documentary"],
  "capabilities": ["search", "details", "sources"],
  "permissions": ["search", "details", "sources"],
  "allowedHosts": ["example.org"]
}`

const SAMPLE_EXTENSION = `/** ReelForge extension entry point (ES module) */
export default {
  // Optional: browse a category supplied by ReelForge.
  async browse({ category = 'movies', page = 1, limit = 24 }) {
    const res = await fetch(\`https://example.org/api/browse?c=\${category}&p=\${page}\`)
    const data = await res.json()
    return { items: data.items.map(toMedia) }
  },

  // Required for search support.
  async search(query, { limit = 24 } = {}) {
    const res = await fetch(\`https://example.org/api/search?q=\${encodeURIComponent(query)}\`)
    const data = await res.json()
    return { items: data.results.slice(0, limit).map(toMedia) }
  },

  // Optional: richer metadata for the details page.
  async details(externalId) {
    const res = await fetch(\`https://example.org/api/item/\${externalId}\`)
    const item = await res.json()
    return { item: { ...toMedia(item), description: item.summary, sources: item.files.map(toSource) } }
  },

  // Optional: playback sources.
  async sources(externalId) {
    const res = await fetch(\`https://example.org/api/item/\${externalId}\`)
    const item = await res.json()
    return {
      sources: item.files.map(toSource),
      subtitles: [],
    }
  },
}

function toMedia(item) {
  return {
    externalId: String(item.id),
    title: item.name,
    type: 'movie',
    year: item.year,
    posterUrl: item.image,
    description: item.summary,
    genres: item.tags ?? [],
    identifiers: { example: String(item.id) },
  }
}

function toSource(file) {
  return {
    id: file.name,
    url: file.url,          // must be https
    format: 'mp4',          // mp4 | webm | hls | dash
    label: file.label ?? file.name,
    provider: 'Example Source',
  }
}`

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'manifest', label: 'Manifest' },
  { id: 'sdk', label: 'SDK' },
  { id: 'permissions', label: 'Permissions' },
  { id: 'publishing', label: 'Publishing' },
  { id: 'troubleshooting', label: 'Troubleshooting' },
]

function Code({ children }: { children: string }) {
  return (
    <pre className="overflow-x-auto rounded-xl border border-line bg-raised/60 p-4 text-[11.5px] leading-relaxed text-fg">
      <code>{children}</code>
    </pre>
  )
}

export default function DeveloperPage() {
  const [tab, setTab] = useState('overview')
  const [manifestText, setManifestText] = useState(SAMPLE_MANIFEST)
  const [result, setResult] = useState<ReturnType<typeof validateManifest> | null>(null)
  const { push: toast } = useToast()

  usePageMeta({
    title: 'Developer documentation',
    description: 'Build ReelForge extensions: manifest specification, SDK API, permissions and publishing.',
    path: '/developer',
  })

  const validate = () => {
    try {
      const parsed = JSON.parse(manifestText)
      setResult(validateManifest(parsed))
    } catch (error) {
      setResult({ ok: false, errors: [`JSON is not valid: ${(error as Error).message}`], warnings: [] })
    }
  }

  const download = (name: string, content: string, type = 'application/json') => {
    const blob = new Blob([content], { type })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = name
    anchor.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Developers"
        title="Build for ReelForge"
        description={`The extension SDK is at version ${SDK_VERSION}. Extensions are ES modules that return structured data; they never touch the ReelForge interface.`}
        actions={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              icon="download"
              onClick={() => download('reelforge.json', SAMPLE_MANIFEST)}
            >
              Manifest
            </Button>
            <Button icon="download" onClick={() => download('extension.js', SAMPLE_EXTENSION, 'text/javascript')}>
              Starter module
            </Button>
          </div>
        }
      />

      <Tabs tabs={TABS} value={tab} onChange={setTab} />

      {tab === 'overview' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="p-5 lg:col-span-2">
            <h2 className="text-[15px] font-semibold text-fg">How extensions work</h2>
            <ol className="mt-3 space-y-3 text-[13px] leading-relaxed text-muted">
              {[
                'Publish a public GitHub repository with a reelforge.json manifest and an entry module.',
                'A user adds the repository URL. ReelForge fetches the manifest and validates it against the schema.',
                'The extension is installed into that user’s account after they accept the requested permissions.',
                'At runtime the module is served by ReelForge and imported inside a sandboxed iframe with an opaque origin.',
                'Calls such as search, details and sources are sent as JSON messages with timeouts and schema checks.',
              ].map((step, index) => (
                <li key={step} className="flex gap-3">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-accent/10 text-[11px] font-semibold text-accent">
                    {index + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            <div className="mt-5 rounded-xl border border-line bg-raised/50 p-3 text-[12px] leading-relaxed text-muted">
              <p className="font-medium text-fg">Rights and safety</p>
              <p className="mt-1">
                Only integrate content that you are authorised to distribute, public-domain material, or providers that
                explicitly permit integration. ReelForge does not support DRM circumvention, paywall bypassing,
                authentication bypassing or scraping that violates a provider’s terms.
              </p>
            </div>
          </Card>
          <Card className="p-5">
            <h2 className="text-[15px] font-semibold text-fg">Manifest locations</h2>
            <p className="mt-1 text-[12.5px] text-muted">ReelForge looks for the first of these paths:</p>
            <ul className="mt-2 space-y-1 font-mono text-[11.5px] text-fg">
              {MANIFEST_FILENAMES.map((name) => (
                <li key={name} className="rounded border border-line px-2 py-1">
                  /{name}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[11.5px] leading-relaxed text-muted">
              A monorepo can also use <code className="text-fg">extensions/examples/&lt;name&gt;/reelforge.json</code>.
            </p>
          </Card>
          <Card className="p-5 lg:col-span-3">
            <h2 className="text-[15px] font-semibold text-fg">HTTP API</h2>
            <p className="mt-1 text-[12.5px] text-muted">
              All endpoints return <code>{'{ data }'}</code> on success and <code>{'{ error: { code, message } }'}</code> on failure.
              Mutations require the <code>x-reelforge-csrf: 1</code> header and a session cookie.
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-[11.5px]">
                <thead className="text-faint">
                  <tr>
                    <th className="py-1.5 pr-4 font-medium">Endpoint</th>
                    <th className="py-1.5 pr-4 font-medium">Method</th>
                    <th className="py-1.5 font-medium">Purpose</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line text-muted">
                  {[
                    ['/api/auth/register', 'POST', 'Create an account'],
                    ['/api/auth/me', 'GET', 'Current user and counts'],
                    ['/api/library/summary', 'GET', 'Watchlist, favourites, collections, progress'],
                    ['/api/progress', 'POST', 'Upsert playback position'],
                    ['/api/search', 'GET', 'Cached metadata and library search'],
                    ['/api/extensions/repositories', 'POST', 'Validate and add a GitHub repository'],
                    ['/api/extensions/source', 'GET', 'Extension module source (sandbox)'],
                    ['/api/extensions/sandbox', 'GET', 'Sandbox document with per-extension CSP'],
                    ['/api/admin/stats', 'GET', 'Operational counts (admin only)'],
                  ].map(([path, method, purpose]) => (
                    <tr key={path}>
                      <td className="py-1.5 pr-4 font-mono text-fg">{path}</td>
                      <td className="py-1.5 pr-4">{method}</td>
                      <td className="py-1.5">{purpose}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'manifest' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-5">
            <h2 className="text-[15px] font-semibold text-fg">Manifest validator</h2>
            <p className="mt-1 text-[12.5px] text-muted">Paste a manifest to validate it with the same code the server uses.</p>
            <div className="mt-3">
              <Textarea
                value={manifestText}
                onChange={(event) => setManifestText(event.target.value)}
                className="min-h-[260px] font-mono text-[11.5px]"
                spellCheck={false}
                aria-label="Manifest JSON"
              />
            </div>
            <div className="mt-3 flex gap-2">
              <Button onClick={validate} icon="check">
                Validate
              </Button>
              <Button variant="secondary" onClick={() => setManifestText(SAMPLE_MANIFEST)}>
                Reset
              </Button>
            </div>
            {result && (
              <div className="mt-4 space-y-2">
                <Badge tone={result.ok ? 'ok' : 'danger'}>{result.ok ? 'Manifest is valid' : 'Manifest has errors'}</Badge>
                {result.errors.map((error) => (
                  <p key={error} className="rounded-lg border border-danger/25 bg-danger/5 px-2.5 py-1.5 text-[11.5px] text-danger">
                    {error}
                  </p>
                ))}
                {result.warnings.map((warning) => (
                  <p key={warning} className="rounded-lg border border-gold/30 bg-gold/5 px-2.5 py-1.5 text-[11.5px] text-fg">
                    {warning}
                  </p>
                ))}
              </div>
            )}
          </Card>
          <Card className="p-5">
            <h2 className="text-[15px] font-semibold text-fg">Required fields</h2>
            <dl className="mt-3 space-y-2 text-[12.5px]">
              {[
                ['id', 'Lowercase identifier, dots and dashes allowed. Must be globally unique.'],
                ['name / description', 'Shown in the extensions catalogue and permission dialog.'],
                ['version', 'Semantic version. Bumping it marks updates for installed users.'],
                ['author / license', 'Attribution and licence of the extension code.'],
                ['sdkVersion', 'MAJOR.MINOR. This build supports 1.x.'],
                ['categories', 'movie, series, anime, documentary, short, other.'],
                ['capabilities', 'browse, search, details, sources, subtitles.'],
                ['permissions', 'Capabilities the user must accept before install.'],
                ['allowedHosts', 'Hosts the sandbox may contact. Nothing else is reachable.'],
              ].map(([field, meaning]) => (
                <div key={field} className="rounded-lg border border-line px-2.5 py-1.5">
                  <dt className="font-mono text-[11.5px] text-fg">{field}</dt>
                  <dd className="text-muted">{meaning}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>
      )}

      {tab === 'sdk' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-5 lg:col-span-2">
            <h2 className="text-[15px] font-semibold text-fg">Entry module</h2>
            <p className="mt-1 text-[12.5px] text-muted">
              Default-export an object. Methods receive plain arguments and must return the documented shapes.
            </p>
            <div className="mt-3">
              <Code>{SAMPLE_EXTENSION}</Code>
            </div>
          </Card>
          <Card className="p-5">
            <h2 className="text-[15px] font-semibold text-fg">Return shapes</h2>
            <div className="mt-3">
              <Code>{`search(query, { limit }) => { items: RawMedia[] }
browse({ category, page, limit }) => { items: RawMedia[] }
details(externalId) => { item: RawMedia & { sources?, subtitles? } }
sources(externalId) => { sources: RawSource[], subtitles?: RawSubtitle[] }`}</Code>
            </div>
            <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
              Extra fields are dropped. URLs must be https. The host validates every response with a schema before use.
            </p>
          </Card>
          <Card className="p-5">
            <h2 className="text-[15px] font-semibold text-fg">Playback sources</h2>
            <div className="mt-3">
              <Code>{`{
  id: "hd",
  url: "https://example.org/file.mp4",
  format: "mp4",        // mp4 | webm | hls | dash
  label: "720p",        // optional
  provider: "Example",  // optional
  quality: "720p",      // optional, only if real
  verified: false       // optional, only if you checked it
}`}</Code>
            </div>
            <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
              Never invent quality or availability. If a format is not playable by the browser, ReelForge shows an error
              instead of pretending it works.
            </p>
          </Card>
        </div>
      )}

      {tab === 'permissions' && (
        <Card className="p-5">
          <h2 className="text-[15px] font-semibold text-fg">Security model</h2>
          <p className="mt-1 max-w-3xl text-[12.5px] leading-relaxed text-muted">
            Every extension is treated as untrusted. These controls are enforced by the host, not by the extension.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {[
              ['Isolation', 'Runs in an iframe with sandbox="allow-scripts" and an opaque origin. No cookies, DOM or storage access.'],
              ['Capability checks', 'A method that is not declared in capabilities is rejected before it reaches the sandbox.'],
              ['Network policy', 'The sandbox document ships a CSP with connect-src limited to manifest allowedHosts.'],
              ['Timeouts', 'Startup has 15 seconds; every call has 14 seconds. Late responses are discarded.'],
              ['Schema validation', 'Every inbound message and returned payload is validated before the app uses it.'],
              ['Error fallback', 'A failed extension never breaks the app; it is marked unhealthy and retried later.'],
            ].map(([title, description]) => (
              <div key={title} className="rounded-xl border border-line p-3">
                <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-fg">
                  <Icon name="shield" size={13} className="text-accent" />
                  {title}
                </p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{description}</p>
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === 'publishing' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-5">
            <h2 className="text-[15px] font-semibold text-fg">Release checklist</h2>
            <ul className="mt-3 space-y-2 text-[12.5px] text-muted">
              {[
                'The repository is public and contains a valid reelforge.json.',
                'The entry module is an ES module with a default export.',
                'Version is bumped following semantic versioning.',
                'Every allowed host is necessary and documented.',
                'Playback URLs point to content you may distribute.',
                'The licence of the extension code is declared.',
              ].map((item) => (
                <li key={item} className="flex gap-2">
                  <Icon name="check" size={14} className="mt-0.5 shrink-0 text-accent" />
                  {item}
                </li>
              ))}
            </ul>
          </Card>
          <Card className="p-5">
            <h2 className="text-[15px] font-semibold text-fg">Review process</h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
              Community extensions are installed by users from repositories they choose. Official listings are curated
              and can be disabled by administrators if a report confirms broken or malicious behaviour.
            </p>
            <p className="mt-3 text-[12.5px] leading-relaxed text-muted">
              To request an official listing, open an issue on the ReelForge repository with the manifest, the rights
              basis for the content, and a description of the data source.
            </p>
            <a
              href="https://github.com/AzanChishiya/reelforge/issues"
              target="_blank"
              rel="noreferrer noopener"
              className="mt-4 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-accent hover:underline"
            >
              Open an issue
              <Icon name="arrowUpRight" size={13} />
            </a>
          </Card>
        </div>
      )}

      {tab === 'troubleshooting' && (
        <div className="space-y-3">
          {[
            ['“No ReelForge manifest was found”', 'Add reelforge.json to the repository root, or place it in extensions/examples/<name>/. Check that the file is valid JSON.'],
            ['“Incompatible SDK”', 'sdkVersion must be 1.0 for this build. Use the SDK in extensions/sdk/index.d.ts.'],
            ['“GitHub rate limit reached”', 'Unauthenticated GitHub requests are limited. Retry later; operators can set GITHUB_TOKEN.'],
            ['Extension installs but search returns nothing', 'Check the browser console for sandbox log messages. Most failures are CORS or a wrong response shape.'],
            ['“Playback problem” in the player', 'The provider may have removed the file or the browser cannot decode it. Return several sources when possible.'],
            ['Search is slow', 'Limit each response to 24 items and avoid sequential requests inside the extension.'],
          ].map(([question, answer]) => (
            <Card key={question} className="p-4">
              <p className="text-[13px] font-medium text-fg">{question}</p>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{answer}</p>
            </Card>
          ))}
          <EmptyState
            icon="code"
            title="Read the full documentation"
            description="Architecture, extension SDK and deployment guides live in the docs/ folder of the repository."
            action={
              <Button
                variant="secondary"
                icon="external"
                onClick={() => window.open('https://github.com/AzanChishiya/reelforge/tree/main/docs', '_blank', 'noopener')}
              >
                Open docs
              </Button>
            }
          />
        </div>
      )}

      <p className="text-[11px] text-faint">
        Need a reference implementation? The official Internet Archive extension is bundled at
        <code className="mx-1 text-fg">extensions/examples/internet-archive</code>
        and is MIT licensed.
      </p>
      <button className="hidden" onClick={() => toast({ title: ' ' })} />
    </div>
  )
}
