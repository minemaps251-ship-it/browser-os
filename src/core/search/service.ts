import type { ApplicationManifest } from '../applications/registry'
import type { AppCommand } from '../commands/service'
import type { FileSystemNode, NodeId } from '../filesystem/types'
import type { AppId, ProcessId, WindowId } from '../shared/ids'
import type { Runtime } from '../runtime/service'
import type { FileOpenResult } from '../applications/fileOpening'

export const SEARCH_GROUP_LIMIT = 10
interface ResultBase {
  readonly key: string
  readonly label: string
  readonly detail: string
}
export type SearchResult =
  | (ResultBase & { readonly kind: 'app'; readonly appId: AppId })
  | (ResultBase & { readonly kind: 'file'; readonly fileId: NodeId })
  | (ResultBase & {
      readonly kind: 'command'
      readonly owner: ProcessId
      readonly commandId: string
      readonly windowId: WindowId
    })
export interface SearchContext {
  readonly owner: ProcessId
  readonly windowId: WindowId
  readonly label: string
}
const fold = (text: string) => text.normalize('NFC').toLowerCase()
function score(label: string, query: string) {
  const name = fold(label)
  if (!query || name === query) return 0
  if (name.startsWith(query)) return 1
  if (query.split(/\s+/).every((word) => name.includes(word))) return 2
  return 3
}
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
function ranked<T extends ResultBase>(
  values: readonly T[],
  query: string,
): T[] {
  return values
    .filter((value) => score(value.label, query) < 3)
    .sort(
      (a, b) =>
        score(a.label, query) - score(b.label, query) ||
        compare(fold(a.label), fold(b.label)) ||
        compare(a.key, b.key),
    )
    .slice(0, SEARCH_GROUP_LIMIT)
}
function pathOf(
  node: FileSystemNode,
  nodes: ReadonlyMap<NodeId, FileSystemNode>,
) {
  const parts: string[] = []
  const seen = new Set<NodeId>()
  let current: FileSystemNode | undefined = node
  while (current?.parentId !== null) {
    if (!current || seen.has(current.id)) return 'Path unavailable'
    seen.add(current.id)
    parts.push(current.name)
    current = nodes.get(current.parentId)
  }
  const path = '/' + parts.reverse().join('/')
  return path.length > 512 ? '…' + path.slice(-511) : path
}
export function searchWorkspace(
  input: {
    apps: readonly ApplicationManifest[]
    nodes: readonly FileSystemNode[]
    commands: readonly AppCommand[]
    context: SearchContext | null
  },
  text: string,
): readonly SearchResult[] {
  const query = fold(text.trim().slice(0, 256))
  const apps: SearchResult[] = ranked(
    input.apps.map((app) => ({
      kind: 'app' as const,
      key: `app:${app.id}`,
      appId: app.id,
      label: app.name,
      detail: app.description,
    })),
    query,
  )
  const context = input.context
  const commands: SearchResult[] = context
    ? ranked(
        input.commands
          .filter((command) => command.enabled)
          .map((command) => ({
            kind: 'command' as const,
            key: `command:${context.owner}:${command.id}`,
            owner: context.owner,
            windowId: context.windowId,
            commandId: command.id,
            label: command.label,
            detail: `${context.label} · ${command.group}`,
          })),
        query,
      )
    : []
  if (!query) return [...apps, ...commands]
  const nodes = new Map(input.nodes.map((node) => [node.id, node]))
  const files = ranked(
    input.nodes
      .filter((node) => node.kind === 'file')
      .map((node) => ({
        kind: 'file' as const,
        key: `file:${node.id}`,
        fileId: node.id,
        label: node.name,
        detail: '',
      })),
    query,
  ).map((result) => ({
    ...result,
    detail: pathOf(nodes.get(result.fileId)!, nodes),
  }))
  return [...apps, ...files, ...commands]
}

type ActionRuntime = Pick<
  Runtime,
  'registry' | 'launch' | 'windows' | 'listProcesses' | 'restoreWindow'
> & {
  openFile(id: NodeId): Promise<FileOpenResult>
  commands: { execute(owner: ProcessId, id: string): boolean }
}
export type SearchActionResult =
  { ok: true; windowId: WindowId } | { ok: false; message: string }
export async function activateSearchResult(
  runtime: ActionRuntime,
  result: SearchResult,
): Promise<SearchActionResult> {
  try {
    if (result.kind === 'command') {
      const window = runtime.windows.getState().byId[result.windowId]
      if (
        window?.processId !== result.owner ||
        !runtime
          .listProcesses()
          .some(
            (process) =>
              process.id === result.owner && process.status === 'running',
          )
      )
        return {
          ok: false,
          message:
            'This action is no longer available. Open search again from the application you want to use.',
        }
      runtime.restoreWindow(result.windowId)
      return runtime.commands.execute(result.owner, result.commandId)
        ? { ok: true, windowId: result.windowId }
        : { ok: false, message: 'This action is no longer available.' }
    }
    const opened =
      result.kind === 'app'
        ? await runtime.launch(result.appId)
        : await runtime.openFile(result.fileId)
    return opened.ok
      ? { ok: true, windowId: opened.windowId }
      : { ok: false, message: opened.message }
  } catch {
    return {
      ok: false,
      message: 'This search result could not be opened. Please retry.',
    }
  }
}
