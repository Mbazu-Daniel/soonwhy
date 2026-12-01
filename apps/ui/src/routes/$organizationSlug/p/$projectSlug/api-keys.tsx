import { useMemo, useState, type FormEvent } from 'react';
import { Link, createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Check, Copy, KeyRound, Loader2, Plus, Search, X } from 'lucide-react';
import { Button } from '~/components/ui/button';
import { Card, CardContent } from '~/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '~/components/ui/dialog';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { Skeleton } from '~/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { QueryErrorState } from '~/components/query-error-state';
import { api } from '~/lib/api';
import { useProject } from '~/lib/project-context';
import { MCP_READ_SCOPE, MCP_WRITE_SCOPE, SOURCEMAPS_WRITE_SCOPE } from '~/lib/api-key-scopes';
import { McpConnectGuide } from '~/components/mcp-connect-guide';
import type { ApiKey } from '~/lib/types';

export const Route = createFileRoute('/$organizationSlug/p/$projectSlug/api-keys')({ component: ApiKeysPage });

function ApiKeysPage() {
  const { orgSlug, projectSlug, projectId } = useProject();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [newKey, setNewKey] = useState<ApiKey | null>(null);
  const [copied, setCopied] = useState(false);

  const keys = useQuery({
    queryKey: ['api-keys', projectId],
    queryFn: () => api.get<ApiKey[]>(`/projects/${projectId}/api-keys`),
    enabled: !!projectId,
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/projects/${projectId}/api-keys/${encodeURIComponent(id)}`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['api-keys', projectId] }),
  });

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const list = keys.data ?? [];
    if (!needle) return list;
    return list.filter((key) => key.name.toLowerCase().includes(needle) || key.prefix.toLowerCase().includes(needle));
  }, [keys.data, search]);

  async function copyKey() {
    if (!newKey?.key) return;
    await navigator.clipboard?.writeText(newKey.key);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  if (!projectId) {
    return (
      <Card className="border-dashed shadow-none">
        <CardContent className="p-12 text-center">
          <KeyRound className="mx-auto h-6 w-6 text-primary" />
          <p className="mt-3 text-sm font-medium">Choose a project</p>
          <p className="mt-1 text-xs text-muted-foreground">API keys belong to a specific project.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="mx-auto w-full space-y-6 pb-10">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            <Link to="/$organizationSlug/p/$projectSlug/settings" params={{ organizationSlug: orgSlug!, projectSlug: projectSlug! }} className="hover:text-foreground">
              Settings
            </Link>
            <span className="px-2">/</span>
            API keys
          </p>
         
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="outline" onClick={() => setConnectOpen(true)}>
            <Bot />
            Connect AI assistant
          </Button>
          <Button onClick={() => setCreating(true)}>
            <Plus />
            Create key
          </Button>
        </div>
      </header>

      {newKey?.key && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">Copy api key</p>
            <div className="mt-3 flex gap-2">
              <code className="min-w-0 flex-1 break-all rounded-md bg-black/40 px-3 py-2 font-mono text-xs text-amber-100">{newKey.key}</code>
              <Button variant="outline" size="icon" aria-label="Copy API key" className="border-amber-500/40 bg-transparent hover:bg-amber-500/20 hover:text-inherit" onClick={() => void copyKey()}>
                {copied ? <Check /> : <Copy />}
              </Button>
            </div>
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{copied ? 'Copied.' : 'Keep this key in your secret manager.'}</p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Dismiss"
            className="shrink-0 text-amber-700 hover:bg-amber-500/20 hover:text-amber-900 dark:text-amber-300 dark:hover:text-amber-100"
            onClick={() => {
              setNewKey(null);
              setCopied(false);
            }}
          >
            <X />
          </Button>
        </div>
      )}

      <div className="flex items-center gap-4">
        <div className="relative w-full max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Search API keys"
            placeholder="Search API keys..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="pl-9"
          />
        </div>
      </div>

      {keys.isError ? (
        <QueryErrorState onRetry={() => void keys.refetch()} />
      ) : (
        <Card className="overflow-hidden shadow-none">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5">Name</TableHead>
                <TableHead>Token</TableHead>
                <TableHead>Created</TableHead>
                <TableHead>Last used</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead className="w-28 pr-5" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {keys.isLoading ? (
                Array.from({ length: 3 }).map((_, index) => (
                  <TableRow key={index} className="hover:bg-transparent">
                    <TableCell colSpan={6}>
                      <Skeleton className="h-8" />
                    </TableCell>
                  </TableRow>
                ))
              ) : filtered.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={6} className="h-56 text-center">
                    <KeyRound className="mx-auto h-6 w-6 text-primary" />
                    <p className="mt-3 text-sm font-medium">{keys.data?.length ? 'No keys match your search' : 'No API keys yet'}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {keys.data?.length ? 'Try a different name or token prefix.' : 'Create a key to connect a shipper to this project.'}
                    </p>
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((key) => (
                  <TableRow key={key.id}>
                    <TableCell className="pl-5 font-medium">
                      {key.name}
                      {key.scopes?.includes(MCP_READ_SCOPE) && <span className="ml-2 rounded border border-border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">MCP</span>}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">{key.prefix}••••••••</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{key.createdAt ? new Date(key.createdAt).toLocaleString() : '—'}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{key.lastUsedAt ? new Date(key.lastUsedAt).toLocaleString() : 'Never'}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{key.expiresAt ? new Date(key.expiresAt).toLocaleString() : 'Never'}</TableCell>
                    <TableCell className="pr-5 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-[#F2555A] hover:bg-[#F2555A]/10 hover:text-[#F2555A]"
                        disabled={remove.isPending}
                        onClick={() => remove.mutate(key.id)}
                        aria-label={`Revoke ${key.name}`}
                      >
                        Revoke
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>
      )}

      <Dialog open={connectOpen} onOpenChange={setConnectOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Connect an AI assistant</DialogTitle>
            <DialogDescription>Add Soonwhy as an MCP server.</DialogDescription>
          </DialogHeader>
          <McpConnectGuide apiKey={newKey?.key && newKey.scopes?.includes(MCP_READ_SCOPE) ? newKey.key : undefined} />
        </DialogContent>
      </Dialog>

      {creating && (
        <CreateKeyDialog
          projectId={projectId}
          onOpenChange={setCreating}
          onCreated={(key) => {
            setNewKey(key);
            setCopied(false);
            if (key.scopes?.includes(MCP_READ_SCOPE)) setConnectOpen(true);
          }}
        />
      )}
    </div>
  );
}

function CreateKeyDialog({
  projectId,
  onOpenChange,
  onCreated,
}: {
  projectId: string;
  onOpenChange: (open: boolean) => void;
  onCreated: (key: ApiKey) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [mcpAccess, setMcpAccess] = useState(false);
  const [mcpWrite, setMcpWrite] = useState(false);
  const [sourceMaps, setSourceMaps] = useState(false);

  const create = useMutation({
    mutationFn: () => api.post<ApiKey>(`/projects/${projectId}/api-keys`, {
      name: name.trim() || (sourceMaps ? 'Source map key' : mcpAccess ? 'MCP key' : 'Ingestion key'),
      scopes: [
        ...(mcpAccess ? (mcpWrite ? [MCP_READ_SCOPE, MCP_WRITE_SCOPE] : [MCP_READ_SCOPE]) : []),
        ...(sourceMaps ? [SOURCEMAPS_WRITE_SCOPE] : []),
      ],
    }),
    onSuccess: (key) => {
      onCreated(key);
      void queryClient.invalidateQueries({ queryKey: ['api-keys', projectId] });
      onOpenChange(false);
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    create.mutate();
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create API key</DialogTitle>
          <DialogDescription>The raw key is shown once, right after it is created.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="api-key-name">Name</Label>
            <Input
              id="api-key-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Production shipper"
              maxLength={100}
              autoFocus
            />
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={mcpAccess} onChange={(event) => setMcpAccess(event.target.checked)} />
            <span>
              Allow read access over MCP
              <span className="block text-xs text-muted-foreground">Lets an AI assistant read this project's errors, logs, traces and findings. It cannot change anything unless you also allow changes. Leave off for ingestion keys.</span>
            </span>
          </label>
          {mcpAccess && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={mcpWrite} onChange={(event) => setMcpWrite(event.target.checked)} />
              <span>
                Also allow changes over MCP
                <span className="block text-xs text-muted-foreground">Lets the assistant set a finding's status and request a root cause analysis, which uses AI quota. Nothing else.</span>
              </span>
            </label>
          )}
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={sourceMaps} onChange={(event) => setSourceMaps(event.target.checked)} />
            <span>
              Allow source map uploads
              <span className="block text-xs text-muted-foreground">Lets your build upload source maps so minified browser errors show your original code. Use a separate key kept in CI, never in browser code.</span>
            </span>
          </label>
          {create.isError && <p role="alert" className="text-sm text-destructive">Could not create the key. Try again.</p>}
          <Button type="submit" className="w-full" disabled={create.isPending}>
            {create.isPending ? <Loader2 className="animate-spin" /> : <Plus />}
            Create key
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

