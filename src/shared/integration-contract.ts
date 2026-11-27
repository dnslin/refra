export const integrationRequests = {
  read: 'refra.integration.read',
  plan: 'refra.integration.plan',
  apply: 'refra.integration.apply',
  remove: 'refra.integration.remove',
} as const

export type IntegrationStatus = {
  state: 'approval_required' | 'disabled' | 'unavailable' | 'ready'
  mode: 'inactive' | 'application'
  detail?: string
}
export type IntegrationOperation = 'install' | 'remove'
export type IntegrationPlanInput = { operation: IntegrationOperation }
export type IntegrationConfirmation = { planId: string }
export type IntegrationPlanView = {
  planId: string
  operation: IntegrationOperation
  expiresAt: number
  scope: string
  directories: string[]
  files: { path: string; action: 'create' | 'update' }[]
  conflicts: string[]
  resources: { node: string; cli: string; client: string; launcher: string }
}
export type IntegrationRemoval = {
  removed: string[]
  preserved: string[]
  issues: { path: string; message: string }[]
  state: IntegrationStatus
}

declare module 'orca' {
  interface PluginRequests {
    [integrationRequests.read]: { output: IntegrationStatus }
    [integrationRequests.plan]: { input: IntegrationPlanInput; output: IntegrationPlanView }
    [integrationRequests.apply]: { input: IntegrationConfirmation; output: IntegrationStatus }
    [integrationRequests.remove]: { input: IntegrationConfirmation; output: IntegrationRemoval }
  }
}
