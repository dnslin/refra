import assert from 'node:assert/strict'
import type { ConfigurationSnapshot } from '../../src/shared/plugin-contract.ts'
import type { MeetingStore } from '../../src/plugin/meeting-store.ts'

/** Fixtures create approved revisions through the same transactional save API as the Worker. */
export function savePreparation(store: MeetingStore, snapshot: ConfigurationSnapshot) {
  assert.ok(snapshot.configuration)
  for (let revision = store.readConfiguration().revision; revision < snapshot.revision; revision++) {
    const result = store.saveConfiguration(revision, snapshot.configuration)
    assert.ok(result.ok, JSON.stringify(result))
    assert.equal(result.value.revision, revision + 1)
  }
}
