import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { record } from './configuration.ts'
import { validId } from './host-protocol.ts'
import type { ApplicationRuntime } from './application-runtime.ts'

export type ComponentIdentity = { version: 1; installationId: string; profileId: string; locationPolicy: 'user-state-v1' }
export type ComponentStore = { get(key: string): Promise<unknown>; set(key: string, value: ComponentIdentity): Promise<void> }
const identityKey = 'refra.bootstrap.identity.v1'

export async function componentIdentity(store: ComponentStore): Promise<ComponentIdentity | undefined> {
  const value = await store.get(identityKey)
  if (value === null) return undefined
  const item = record(value)
  if (item?.version !== 1 || item.locationPolicy !== 'user-state-v1' || !validId(item.installationId) || !validId(item.profileId)
    || Object.keys(item).some(key => !['version', 'installationId', 'profileId', 'locationPolicy'].includes(key))) {
    throw new Error('组件安装身份损坏或读取未确认；不会重置永久 ID。')
  }
  return item as ComponentIdentity
}

export function newComponentIdentity(): ComponentIdentity {
  return { version: 1, installationId: randomUUID(), profileId: randomUUID(), locationPolicy: 'user-state-v1' }
}

/** Under the publication claim: only an initial explicit install may initialize IDs; refresh always reuses them. */
export async function bootstrapComponent(store: ComponentStore, identity: ComponentIdentity, root: string, mode: 'initialize' | 'reuse'): Promise<ApplicationRuntime> {
  const current = await componentIdentity(store)
  if (!current && mode === 'reuse') throw new Error('组件持久身份连续性丢失；不会从 owned 文件自动重建身份。')
  if (current && (current.installationId !== identity.installationId || current.profileId !== identity.profileId)) {
    throw new Error('组件安装身份在批准后变化；拒绝认领另一个命名空间。')
  }
  if (!current) {
    try {
      await store.set(identityKey, identity)
      const saved = await componentIdentity(store)
      if (saved?.installationId !== identity.installationId || saved.profileId !== identity.profileId) throw new Error('身份读回不一致。')
    } catch (cause) {
      throw Object.assign(new Error('组件身份持久化结果未知；未发布入口，不会自动重置或重试写入。', { cause }), { code: 'identity_write_unknown' })
    }
  }
  return { version: 1, installationRoot: root, installationId: identity.installationId, profileId: identity.profileId, metadataPath: join(root, 'application.json') }
}
