import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { cn } from '~/lib/utils';
import { useSidebar } from '~/lib/sidebar-context';
import { useProject } from '~/lib/project-context';
import { Button } from '~/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '~/components/ui/dropdown-menu';
import { Avatar, AvatarFallback } from '~/components/ui/avatar';
import { signOut, clearSession } from '~/lib/auth-client';
import { Check, ChevronDown, ChevronRight, Database, LogOut, PanelLeftClose, PanelLeftOpen, Plus, Settings } from 'lucide-react';
import { api } from '~/lib/api';
import { navGroups } from '~/lib/navigation.config';
import { itemState, visibleGroups, telemetryPresence } from '~/lib/navigation';
import type { ServiceTelemetry } from '~/lib/navigation.types';
import type { NavGroup } from '~/lib/navigation.types';
import { WorkspaceMenu } from '~/components/workspace-switcher';
import { CreateProjectDialog } from '~/components/create-project-dialog';

interface Project { id: string; name: string; slug: string; }

const closedGroupsKey = 'soonwhy.sidebar.closedGroups';

function readClosedGroups(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(closedGroupsKey) ?? '[]') as string[]); } catch { return new Set(); }
}

const adminItems = [
  { to: '/admin/dlq', label: 'DLQ', icon: Database },
] as const;

interface SessionUser { user: { id: string; email: string; name: string | null; image?: string | null }; }

function UserMenu({ collapsed }: { collapsed: boolean }) {
  const navigate = useNavigate();
  const { orgId } = useProject();
  const { data: session } = useQuery({ queryKey: ['session'], queryFn: () => api.get<SessionUser>('/auth/session'), retry: false });
  const members = useQuery({
    queryKey: ['organization-members', orgId],
    queryFn: () => api.get<Array<{ id: string; userId: string; name?: string | null; avatar?: string | null }>>(`/organization/${encodeURIComponent(orgId ?? '')}/members`),
    enabled: !!orgId,
    retry: false,
  });
  const ownMember = members.data?.find((member) => member.userId === session?.user?.id);
  const userName = ownMember?.name || session?.user?.name || session?.user?.email || 'U';
  const userImage = ownMember?.avatar || session?.user?.image || null;
  const userInitial = userName.charAt(0).toUpperCase();

  async function handleSignOut() {
    await signOut();
    clearSession();
    navigate({ to: '/login' });
  }

  return (
    <div className={cn('shrink-0 border-t border-[#242426] p-2', collapsed && 'flex justify-center')}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className={cn('h-11 text-[#F6F6F6] hover:bg-[#151517]', collapsed ? 'w-11 px-0' : 'w-full justify-start gap-3 px-2')} aria-label="User menu">
            {userImage ? (
              <img src={userImage} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
            ) : (
              <Avatar className="h-8 w-8 shrink-0"><AvatarFallback className="bg-[#C9E7EB] font-semibold text-[#182012]">{userInitial}</AvatarFallback></Avatar>
            )}
            {!collapsed && <span className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-medium">{userName}</span>{session?.user?.name && <span className="block truncate text-xs text-[#989898]">{session.user.email}</span>}</span>}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-56 border-[#242426] bg-[#0B0B0C] text-[#F6F6F6]">
          {session?.user && <><div className="px-2 py-2"><p className="truncate text-sm font-medium">{ownMember?.name || session.user.name || session.user.email}</p>{(ownMember?.name || session.user.name) && <p className="truncate text-xs text-muted-foreground">{session.user.email}</p>}</div><DropdownMenuSeparator className="bg-[#242426]" /></>}
          <DropdownMenuItem onClick={handleSignOut} className="focus:bg-[#151517] focus:text-[#F6F6F6]"><LogOut className="mr-2 h-4 w-4" />Sign out</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function Sidebar() {
  const location = useLocation();
  const navigate = useNavigate();
  const { open, close, collapsed, toggleCollapsed } = useSidebar();
  const { orgId, orgSlug, projectId, projectSlug: contextProjectSlug, setProject } = useProject();

  const projects = useQuery({ queryKey: ['projects', orgId], queryFn: () => api.get<Project[]>('/projects'), enabled: !!orgId });
  const member = useQuery({ queryKey: ['member-context', orgId], queryFn: () => api.get<{ role: string }>('/member-context'), enabled: !!orgId, retry: false, staleTime: 300_000 });
  const groups = visibleGroups(navGroups, member.data?.role);
  const staff = useQuery({ queryKey: ['platform-admin-me'], queryFn: () => api.get<{ platformRole: 'none' | 'admin' | 'super_admin' }>('/admin/me'), retry: false, staleTime: 300_000 });
  const platformRole = staff.data?.platformRole ?? 'none';
  const isStaff = platformRole !== 'none';
  const urlProjectSlug = location.pathname.match(/^\/[^/]+\/p\/([^/]+)/)?.[1] ?? null;
  const selectedProjectSlug = urlProjectSlug ?? contextProjectSlug ?? projects.data?.[0]?.slug ?? null;
  const currentProject = projects.data?.find((project) => project.slug === selectedProjectSlug) ?? projects.data?.[0];
  const [createOpen, setCreateOpen] = useState(false);
  const services = useQuery({
    queryKey: ['services', projectId],
    queryFn: () => api.get<ServiceTelemetry[]>(`/projects/${projectId}/services`),
    enabled: !!projectId,
    retry: false,
    staleTime: 60_000,
  });
  const hasTelemetry = telemetryPresence(services.data);
  const [closedGroups, setClosedGroups] = useState<Set<string>>(readClosedGroups);

  function toggleGroup(label: string) {
    setClosedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label); else next.add(label);
      try { localStorage.setItem(closedGroupsKey, JSON.stringify([...next])); } catch { /* storage unavailable */ }
      return next;
    });
  }

  function groupHasActive(group: NavGroup) {
    return group.items.some((item) => item.to !== 'overview' && (location.pathname.endsWith('/' + item.to) || location.pathname.includes('/' + item.to + '/')));
  }

  function selectProject(project: Project) {
    setProject(project);
    if (orgSlug) void navigate({ to: '/$organizationSlug/p/$projectSlug', params: { organizationSlug: orgSlug, projectSlug: project.slug } });
    close();
  }

  useEffect(() => {
    if (!projects.data?.length || urlProjectSlug) return;
    const project = projects.data.find((item) => item.slug === contextProjectSlug) ?? projects.data[0];
    if (project && project.id !== contextProjectSlug) setProject(project);
  }, [projects.data, setProject, urlProjectSlug, contextProjectSlug]);

  return (
    <>
      <div className={open ? 'fixed inset-0 z-40 bg-black/30 lg:hidden' : 'hidden'} onClick={close} aria-hidden="true" />
      <aside className={cn(
        'border-r border-[#242426] bg-[#0B0B0C] flex flex-col fixed top-0 bottom-0 left-0 z-50 w-60 transition-all duration-200 lg:static lg:translate-x-0',
        open ? 'translate-x-0' : '-translate-x-full', collapsed ? 'lg:w-16' : 'lg:w-60',
      )} aria-label="Primary navigation">
        <div className={cn('shrink-0 border-b border-[#242426] p-3', collapsed && 'p-2')}>
          <div className={cn('flex items-center gap-1', collapsed && 'flex-col')}>
            <WorkspaceMenu compact={collapsed} />
            <Button variant="ghost" size="icon" className="hidden h-9 w-9 shrink-0 text-[#989898] hover:bg-[#151517] hover:text-[#F6F6F6] lg:inline-flex" onClick={toggleCollapsed} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </Button>
          </div>
        </div>
        <div className={cn('shrink-0 border-b border-[#242426] p-3', collapsed && 'p-2')}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className={cn('h-12 w-full justify-start text-[#F6F6F6]', collapsed ? 'px-0 justify-center' : 'gap-3 px-2')}>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#151517] text-sm font-semibold text-[#ACFC15]">{currentProject?.name?.charAt(0).toUpperCase() || <Plus className="h-4 w-4" />}</span>
                {!collapsed && <span className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-medium">{currentProject?.name || 'Select project'}</span><span className="block truncate text-xs text-[#989898]">Project</span></span>}
                {!collapsed && <ChevronDown className="h-4 w-4 shrink-0 text-[#989898]" />}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="bottom" className="w-60 border-[#242426] bg-[#0B0B0C] text-[#F6F6F6]">
              <DropdownMenuGroup>{projects.data?.map((project) => <DropdownMenuItem key={project.id} onClick={() => selectProject(project)} className="focus:bg-[#151517] focus:text-[#F6F6F6]"><span className="flex h-6 w-6 items-center justify-center rounded bg-[#151517] text-xs font-semibold text-[#ACFC15]">{project.name.charAt(0).toUpperCase()}</span><span className="min-w-0 flex-1 truncate">{project.name}</span>{project.slug === selectedProjectSlug && <Check className="h-4 w-4 text-[#ACFC15]" />}</DropdownMenuItem>)}</DropdownMenuGroup>
              {projects.data?.length ? <DropdownMenuSeparator className="bg-[#242426]" /> : null}
              <DropdownMenuItem onClick={() => setCreateOpen(true)} className="focus:bg-[#151517] focus:text-[#F6F6F6]"><Plus className="h-4 w-4" />Create project</DropdownMenuItem>
              {orgSlug ? <DropdownMenuItem onClick={() => void navigate({ to: '/$organizationSlug/settings', params: { organizationSlug: orgSlug } })} className="focus:bg-[#151517] focus:text-[#F6F6F6]"><Settings className="h-4 w-4" />Settings</DropdownMenuItem> : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className={cn('flex-1 overflow-y-auto pt-5 pb-3', collapsed ? 'px-2' : 'px-3')}>
          <nav className="space-y-4">{groups.map((group) => { const groupOpen = collapsed || !closedGroups.has(group.label) || groupHasActive(group); return <div key={group.label}>{!collapsed && <button type="button" onClick={() => toggleGroup(group.label)} aria-expanded={groupOpen} className="mb-2 flex w-full items-center justify-between px-3 text-[10px] font-semibold uppercase tracking-[.14em] text-[#989898] hover:text-[#F6F6F6]">{group.label}<ChevronDown className={cn('h-3 w-3 transition-transform', !groupOpen && '-rotate-90')} aria-hidden="true" /></button>}{groupOpen && <div className="space-y-1">{group.items.map((item) => { const isOrgLevel = !!item.orgLevel; const to = orgSlug ? (isOrgLevel ? '/$organizationSlug/' + item.to : (selectedProjectSlug ? (item.to === 'overview' ? '/$organizationSlug/p/$projectSlug/' : `/$organizationSlug/p/$projectSlug/${item.to}`) : '/organizations')) : '/organizations'; const target = orgSlug ? (isOrgLevel ? `/${orgSlug}/${item.to}` : (selectedProjectSlug ? (item.to === 'overview' ? `/${orgSlug}/p/${selectedProjectSlug}/` : `/${orgSlug}/p/${selectedProjectSlug}/${item.to}`) : '/organizations')) : '/organizations'; const currentPath = location.pathname.replace(/\/+$/, ''); const targetPath = target.replace(/\/+$/, ''); const active = targetPath !== '/organizations' && ((item.exact ?? false) ? currentPath === targetPath : currentPath === targetPath || currentPath.startsWith(`${targetPath}/`)); return <Link key={item.to} to={to as never} params={(orgSlug ? { organizationSlug: orgSlug, ...(isOrgLevel ? {} : { projectSlug: selectedProjectSlug ?? '' }) } : undefined) as never} onClick={close} title={collapsed ? item.label : itemState(item, hasTelemetry) === 'setup' ? 'No telemetry yet. Connect a service to see data here.' : undefined} className={cn('group flex items-center rounded-lg py-2.5 text-sm font-medium transition-colors', collapsed ? 'justify-center px-2' : 'gap-3 px-3', active ? 'bg-[#ACFC15] text-[#182012]' : 'text-[#989898] hover:bg-[#151517] hover:text-[#F6F6F6]')} aria-current={active ? 'page' : undefined}><item.icon className="h-[17px] w-[17px] shrink-0" aria-hidden="true" />{!collapsed && <span className="flex-1">{item.label}</span>}{!collapsed && itemState(item, hasTelemetry) === 'setup' && <span className={cn('shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium', active ? 'bg-[#182012]/15 text-[#182012]' : 'bg-[#151517] text-[#989898]')}>Set up</span>}{!collapsed && active && <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}</Link>; })}</div>}</div>; })}{isStaff && <div><p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[.14em] text-[#989898]">SoonWhy Staff<span className="ml-2 rounded bg-[#151517] px-1.5 py-0.5 normal-case tracking-normal text-[#ACFC15]">{platformRole.replace('_', ' ')}</span></p><div className="space-y-1">{adminItems.map((item) => { const currentPath = location.pathname.replace(/\/+$/, ''); const target = item.to.replace(/\/+$/, ''); const active = currentPath === target || currentPath.startsWith(target + '/'); return <Link key={item.to} to={item.to as never} title={collapsed ? item.label : undefined} className={cn('group flex items-center rounded-lg py-2.5 text-sm font-medium transition-colors', collapsed ? 'justify-center px-2' : 'gap-3 px-3', active ? 'bg-[#ACFC15] text-[#182012]' : 'text-[#989898] hover:bg-[#151517] hover:text-[#F6F6F6]')} aria-current={active ? 'page' : undefined}><item.icon className="h-[17px] w-[17px] shrink-0" aria-hidden="true" />{!collapsed && <span className="flex-1">{item.label}</span>}{!collapsed && active && <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}</Link>; })}</div></div>}</nav>
        </div>
        <UserMenu collapsed={collapsed} />
      </aside>
      <CreateProjectDialog open={createOpen} onOpenChange={setCreateOpen} />
    </>
  );
}
