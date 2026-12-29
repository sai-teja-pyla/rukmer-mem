import { getState } from './core.js';
import { activeTeamMember, homeTag, ownsTag } from './tenancy.js';

export type SpaceKind = 'private' | 'team' | 'org';
export type SpaceScope = 'private' | 'team' | 'all';

export type ReadableSpace = {
  tag: string;
  kind: SpaceKind;
  teamId?: string;
  orgId?: string;
  name: string;
};

function teamTag(teamId: string) {
  return `tm_${teamId}`;
}

export function isSharedTag(tag: string) {
  const value = String(tag || '');
  return value.startsWith('tm_') || value.startsWith('org_');
}

export function readableSpaces(actor: string): ReadableSpace[] {
  const state = getState();
  const spaces: ReadableSpace[] = [{ tag: homeTag(actor), kind: 'private', name: 'Private' }];
  const seen = new Set<string>([spaces[0].tag]);
  for (const member of state.teamMembers) {
    if (member.uid !== actor || member.status === 'removed') continue;
    const team = state.teams.find((row) => row.id === member.teamId && !row.archivedAt);
    if (!team || !activeTeamMember(actor, team.id)) continue;
    const tag = teamTag(team.id);
    if (seen.has(tag)) continue;
    seen.add(tag);
    spaces.push({
      tag,
      kind: 'team',
      teamId: team.id,
      orgId: team.orgId || (team.tenantId.startsWith('org_') ? team.tenantId : undefined),
      name: team.name,
    });
  }
  for (const member of state.orgMembers) {
    if (member.uid !== actor || member.status === 'removed') continue;
    if (seen.has(member.orgId)) continue;
    const org = state.orgs.find((row) => row.id === member.orgId);
    seen.add(member.orgId);
    spaces.push({ tag: member.orgId, kind: 'org', orgId: member.orgId, name: org?.name || member.orgId });
  }
  return spaces;
}

function sharedSpaces(actor: string) {
  return readableSpaces(actor).filter((space) => space.kind === 'team' || space.kind === 'org');
}

function isCustomTeam(teamId?: string) {
  return !!teamId && getState().teams.find((team) => team.id === teamId)?.kind === 'custom';
}

function activeMemberCount(teamId: string) {
  const seen = new Set<string>();
  for (const member of getState().teamMembers) {
    if (member.teamId !== teamId || member.status === 'removed' || member.status === 'pending') continue;
    if (!activeTeamMember(member.uid, teamId)) continue;
    seen.add(member.uid);
  }
  return seen.size;
}

/**
 * General teams where the actor works with at least one other active member.
 * A team brain the actor created alone is an Organization in the UI too, but
 * nobody else can read it.
 */
function sharedGeneralTeams(actor: string) {
  return readableSpaces(actor).filter(
    (space) => space.kind === 'team' && !!space.teamId && !isCustomTeam(space.teamId) && activeMemberCount(space.teamId) > 1
  );
}

function generalTeamForOrg(actor: string, orgId: string) {
  return readableSpaces(actor).find(
    (space) => space.kind === 'team' && space.orgId === orgId && (!space.teamId || getState().teams.find((team) => team.id === space.teamId)?.kind !== 'custom')
  );
}

export function spaceTagsFor(actor: string, scope: SpaceScope = 'all', teamId?: string) {
  const spaces = readableSpaces(actor);
  if (teamId) {
    const team = spaces.find((space) => space.kind === 'team' && space.teamId === teamId);
    if (!team) throw Object.assign(new Error('Not a member of this team'), { status: 403 });
    if (scope === 'private') return [];
    return [team.tag];
  }
  if (scope === 'private') return spaces.filter((space) => space.kind === 'private').map((space) => space.tag);
  if (scope === 'team') return sharedSpaces(actor).map((space) => space.tag);
  return spaces.map((space) => space.tag);
}

/** Tags a request may read. Foreign tags are dropped. Owned private sub-tags stay. */
export function readTagsFor(
  actor: string,
  input: { scope?: string; teamId?: string; containerTag?: string; containerTags?: string[] }
) {
  const scope: SpaceScope = input.scope === 'private' || input.scope === 'team' || input.scope === 'org' ? (input.scope === 'org' ? 'team' : input.scope) : 'all';
  const requested = [input.containerTag, ...(input.containerTags || [])].map((tag) => String(tag || '').trim()).filter(Boolean);
  const owned = requested.filter((tag) => ownsTag(actor, tag));
  if (scope === 'private') return owned.length ? owned : spaceTagsFor(actor, 'private');
  if (scope === 'team') return spaceTagsFor(actor, 'team', input.teamId || undefined);
  const teams = spaceTagsFor(actor, 'team');
  const priv = owned.length ? owned : spaceTagsFor(actor, 'private');
  return [...new Set([...priv, ...teams])];
}

/**
 * Where a save in the selected scope is stored.
 * Organization scope never falls back to the personal home tag.
 * An org tag is stored on that organization's general team brain so every
 * Organization read, list, and search looks in the same place.
 */
export function resolveWriteTag(actor: string, scope: string, requested?: string) {
  const spaces = readableSpaces(actor);
  const asked = String(requested || '').trim();
  const shared = scope === 'team' || scope === 'org';
  if (!shared) {
    const privateHit = asked && spaces.some((space) => space.tag === asked && space.kind === 'private');
    return { tag: privateHit || ownsTag(actor, asked) ? asked : homeTag(actor), teamId: undefined as string | undefined, kind: 'private' as const };
  }
  const allowed = spaces.filter((space) => space.kind === 'team' || space.kind === 'org');
  let chosen = allowed.find((space) => space.tag === asked) || allowed.find((space) => space.kind === 'team') || allowed[0];
  if (chosen?.kind === 'org' && chosen.orgId) {
    const team = generalTeamForOrg(actor, chosen.orgId);
    if (team) chosen = team;
  }
  // Someone who created their own team brain before joining a shared one is in
  // two general teams. Organization saves used to land on whichever came first,
  // usually their solo team, where teammates could never see them. When the
  // chosen general team has no other members and the actor belongs to exactly
  // one shared general team, store the memory on that shared team instead.
  // A custom space (marketing, tech, founders) that was asked for explicitly stays.
  if (chosen && chosen.kind === 'team' && chosen.teamId && !(isCustomTeam(chosen.teamId) && chosen.tag === asked)) {
    if (activeMemberCount(chosen.teamId) <= 1) {
      const shared = sharedGeneralTeams(actor);
      if (shared.length === 1 && shared[0].teamId !== chosen.teamId) chosen = shared[0];
    }
  }
  if (!chosen) return { tag: '', teamId: undefined as string | undefined, kind: 'team' as const };
  return {
    tag: chosen.tag,
    teamId: chosen.teamId,
    kind: chosen.kind === 'org' ? ('org' as const) : ('team' as const),
  };
}

/** Label shown after a save. Shared spaces are Organization, never Personal. */
export function spaceSaveLabel(actor: string, tag: string) {
  const space = readableSpaces(actor).find((row) => row.tag === tag);
  if (!space || space.kind === 'private' || !tag) return isSharedTag(tag) ? 'Organization' : 'Personal';
  return 'Organization';
}

export function memorySpaceLabel(tag: string) {
  return isSharedTag(tag) ? 'Organization' : 'Personal';
}
