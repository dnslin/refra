var e={readPanel:`refra.panel.read`,readConfiguration:`refra.configuration.read`,saveConfiguration:`refra.configuration.save`,readRuntime:`refra.runtime.read`,listAvailableAgents:`refra.agents.available`,listStatements:`refra.statements.list`,readStatement:`refra.statement.read`,readMeeting:`refra.meeting.read`,readDecisionPackage:`refra.decision-package.read`,listHistory:`refra.history.list`,followupCapability:`refra.followup.capability`,submitFollowup:`refra.followup.submit`,listFollowups:`refra.followup.list`,readFollowup:`refra.followup.read`},t=`refra.panel.changed`,n={min:1,max:10},r=2e3,i={read:`refra.integration.read`,plan:`refra.integration.plan`,apply:`refra.integration.apply`,remove:`refra.integration.remove`},a=new Set([`required`,`invalid`,`too_long`,`too_few`,`too_many`,`duplicate`]),o=new Set(`invalid_input.project_unresolved.project_changed.revision_conflict.storage_unavailable.not_implemented.sqlite_unavailable.host_binding_required.host_binding_expired.host_binding_unverified.active_meeting_exists.meeting_not_found.meeting_not_closed.meeting_in_flight.request_id_conflict.command_id_conflict.command_expired.protocol_invalid.receipt_pending.project_root_unverified.agent_catalog_unavailable.agent_unavailable.budget_required.budget_exhausted.concurrency_limit.claim_unavailable.attempt_mismatch.dispatch_mismatch.report_unverified.report_conflict.statement_not_found.discussion_not_ready.discussion_mismatch.materials_too_large.discussion_round_limit.host_run_pending.permission_required.followup_scope_denied.input_version_stale.meeting_closed.meeting_stopped.followup_not_found.followup_pending.followup_timeout.reminder_unavailable.member_failed.integration_required.integration_unavailable`.split(`.`)),s=new Set([`host_binding_required`,`host_binding_expired`,`host_binding_unverified`]),c=new Set([`bound`,`expired`,`unverified`]),l=new Set([`awaiting_dispatch`,`proposals_running`,`needs_attention`,`proposals_complete`,`stopped`,`discussion_running`,`consensus`,`disagreement`]),u=new Set([`waiting`,`reserved`,`dispatched`,`answered`,`failed`,`unknown`]),d=new Set([`endorse`,`object`,`abstain`]),f=new Set([`queued`,`reserved`,`dispatched`,`answered`,`unknown`,`failed`,`cancelled`]),p=new Set([`pending`,`sent`,`unknown`,`failed`]),m=new Set([`approval_required`,`disabled`,`unavailable`,`ready`]),h=new Set([`inactive`,`application`]),g=new Set([`install`,`remove`]);function _(e){return typeof e==`object`&&!!e&&!Array.isArray(e)}function v(e){return typeof e==`number`&&Number.isSafeInteger(e)&&e>=0}function y(e){return typeof e==`number`&&Number.isSafeInteger(e)&&e>=1}function b(e){return Array.isArray(e)&&e.every(e=>typeof e==`string`)}function x(e){return typeof e==`string`&&e.trim().length>0&&e.length<=4096&&!e.includes(`\0`)}function S(e){return typeof e==`string`&&e.trim().length>0&&e.length<=8192&&!e.includes(`\0`)}function C(e){if(!_(e))return{ok:!1,error:{code:`invalid_response`,message:`应用级接入状态响应格式无效。`}};let t=e.state,n=e.mode;if(typeof t!=`string`||!m.has(t)||typeof n!=`string`||!h.has(n))return{ok:!1,error:{code:`invalid_response`,message:`应用级接入状态缺少合法的 state 或 mode 字段。`}};let r=t,i=n;return r===`ready`&&i===`application`||r!==`ready`&&i===`inactive`?e.detail!==void 0&&(typeof e.detail!=`string`||e.detail.includes(`\0`)||e.detail.length>8192)?{ok:!1,error:{code:`invalid_response`,message:`应用级接入状态说明字段格式无效。`}}:{ok:!0,value:e.detail===void 0?{state:r,mode:i}:{state:r,mode:i,detail:e.detail}}:{ok:!1,error:{code:`invalid_response`,message:`应用级接入状态与运行模式不一致，已拒绝使用。`}}}function w(e,t){if(!_(e))return{ok:!1,error:{code:`invalid_response`,message:`安装计划响应格式无效，无法预览或确认。`}};if(typeof e.planId!=`string`||e.planId.trim().length===0||e.planId.length>128||e.planId.includes(`\0`))return{ok:!1,error:{code:`invalid_response`,message:`安装计划缺少有效的 planId，无法确认。`}};if(typeof e.operation!=`string`||!g.has(e.operation)||t!==void 0&&e.operation!==t)return{ok:!1,error:{code:`invalid_response`,message:`安装计划操作类型与请求不匹配，已拒绝展示。`}};if(typeof e.expiresAt!=`number`||!Number.isFinite(e.expiresAt)||e.expiresAt<=0)return{ok:!1,error:{code:`invalid_response`,message:`安装计划缺少有效的过期时间，无法确认。`}};if(typeof e.scope!=`string`||e.scope.trim().length===0||e.scope.length>256||e.scope.includes(`\0`))return{ok:!1,error:{code:`invalid_response`,message:`安装计划缺少有效的作用范围说明。`}};if(!Array.isArray(e.directories)||e.directories.length===0||!e.directories.every(x))return{ok:!1,error:{code:`invalid_response`,message:`安装计划目录清单无效，已拒绝展示。`}};if(!Array.isArray(e.files)||!e.files.every(e=>_(e)&&x(e.path)&&(e.action===`create`||e.action===`update`)))return{ok:!1,error:{code:`invalid_response`,message:`安装计划文件变更清单无效，已拒绝展示。`}};if(!Array.isArray(e.conflicts)||!e.conflicts.every(S))return{ok:!1,error:{code:`invalid_response`,message:`安装计划冲突清单格式无效。`}};if(!_(e.resources)||!x(e.resources.node)||!x(e.resources.cli)||!x(e.resources.client)||!x(e.resources.launcher))return{ok:!1,error:{code:`invalid_response`,message:`安装计划运行时资源路径无效，已拒绝展示。`}};let n=e.files.map(e=>({path:e.path,action:e.action}));return{ok:!0,value:{planId:e.planId,operation:e.operation,expiresAt:e.expiresAt,scope:e.scope,directories:[...e.directories],files:n,conflicts:[...e.conflicts],resources:{node:e.resources.node,cli:e.resources.cli,client:e.resources.client,launcher:e.resources.launcher}}}}function T(e){if(!_(e))return{ok:!1,error:{code:`invalid_response`,message:`移除结果响应格式无效，请重新检查状态。`}};if(!Array.isArray(e.removed)||!e.removed.every(x)||!Array.isArray(e.preserved)||!e.preserved.every(x))return{ok:!1,error:{code:`invalid_response`,message:`移除结果的已清理/已保留路径清单格式无效。`}};if(!Array.isArray(e.issues)||!e.issues.every(e=>_(e)&&x(e.path)&&S(e.message)))return{ok:!1,error:{code:`invalid_response`,message:`移除结果的异常清单格式无效。`}};let t=C(e.state);if(!t.ok)return t;let n=e.issues.map(e=>({path:e.path,message:e.message}));return{ok:!0,value:{removed:[...e.removed],preserved:[...e.preserved],issues:n,state:t.value}}}function E(e){return typeof e==`string`&&e.trim().length>0}function D(e){return typeof e==`string`&&c.has(e)}function ee(e){return typeof e==`string`&&l.has(e)}function te(e){return typeof e==`string`&&u.has(e)}function ne(e){return typeof e==`string`&&d.has(e)}function re(e){return _(e)&&typeof e.hostId==`string`&&typeof e.projectId==`string`&&typeof e.workspaceId==`string`}function O(e){return _(e)&&typeof e.workspaceName==`string`&&re(e)}function ie(e){return _(e)&&E(e.id)&&typeof e.name==`string`&&typeof e.default==`boolean`}function ae(e){return _(e)&&Array.isArray(e.agents)&&e.agents.every(ie)}function oe(e){return _(e)&&typeof e.seatId==`string`&&typeof e.displayName==`string`&&E(e.agent)&&typeof e.role==`string`}function se(e){return e===void 0||typeof e==`number`&&Number.isSafeInteger(e)&&e>=n.min&&e<=n.max}function k(e){return _(e)&&typeof e.topic==`string`&&typeof e.constraints==`string`&&Array.isArray(e.seats)&&e.seats.every(oe)&&se(e.maxDiscussionRounds)}function ce(e){return e===null||_(e)&&v(e.callLimit)&&v(e.concurrencyLimit)&&v(e.reservedCount)}function le(e){return _(e)&&typeof e.seatId==`string`&&te(e.status)}function ue(e){return _(e)&&typeof e.roundId==`string`&&y(e.roundNumber)&&v(e.additionalCallLimit)&&(e.allocatedCallLimit===void 0||v(e.allocatedCallLimit))&&v(e.concurrencyLimit)&&v(e.reservedCount)&&_(e.candidate)&&typeof e.candidate.candidateId==`string`&&y(e.candidate.revision)&&v(e.candidate.inputVersion)&&typeof e.candidate.text==`string`&&b(e.candidate.sourceStatementIds)}function de(e){return _(e)&&typeof e.roundId==`string`&&typeof e.candidateId==`string`&&y(e.candidateRevision)&&v(e.inputVersion)&&(e.outcome===`consensus`||e.outcome===`disagreement`)&&b(e.statementIds)}function fe(e){return typeof e.meetingId==`string`&&v(e.inputVersion)&&typeof e.topic==`string`&&ee(e.phase)&&v(e.dispatchedCount)&&v(e.answeredCount)&&ce(e.budget)&&Array.isArray(e.seatProgress)&&e.seatProgress.every(le)&&v(e.configurationRevision)&&k(e.configuration)&&(e.discussion===void 0||ue(e.discussion))&&(e.conclusion===void 0||de(e.conclusion))}function pe(e){return _(e)&&fe(e)&&(e.closedAt===null||typeof e.closedAt==`number`&&Number.isFinite(e.closedAt))&&(e.hostSummary===void 0||typeof e.hostSummary==`string`)}function me(e){return _(e)&&typeof e.closedAt==`number`&&Number.isFinite(e.closedAt)&&typeof e.meetingId==`string`&&e.meetingId.length>0}function he(e){if(!_(e)||!me(e))return!1;let t=e;return typeof t.topic==`string`&&v(t.seatCount)&&(t.outcome===null||t.outcome===`consensus`||t.outcome===`disagreement`)}function ge(e){return _(e)&&Array.isArray(e.items)&&e.items.every(he)&&(e.nextCursor===null||me(e.nextCursor))}function _e(e){return!_(e)||!O(e.project)||!v(e.revision)?!1:e.state===`unbound`?typeof e.reason==`string`&&s.has(e.reason):e.state===`empty`?e.binding===`bound`:e.state===`meeting`&&D(e.binding)&&fe(e)}function ve(e){return _(e)&&typeof e.roundId==`string`&&typeof e.candidateId==`string`&&y(e.candidateRevision)}function ye(e){return typeof e==`string`&&f.has(e)}function be(e){return typeof e==`string`&&p.has(e)}function xe(e){return _(e)&&typeof e.meetingId==`string`&&v(e.inputVersion)&&typeof e.referenceStatementId==`string`&&typeof e.targetSeatId==`string`&&typeof e.requestId==`string`&&ye(e.phase)&&typeof e.createdAt==`number`&&Number.isFinite(e.createdAt)&&be(e.reminder)&&(e.reason===void 0||Ie(e.reason))&&(e.answerStatementId===void 0||typeof e.answerStatementId==`string`)}function Se(e){if(!_(e))return!1;let{question:t,candidate:n}=e;return xe(e)&&typeof t==`string`&&(n===void 0||ve(n))}function Ce(e){return _(e)&&Array.isArray(e.items)&&e.items.every(xe)&&(e.nextCursor===null||v(e.nextCursor))}function we(e){return _(e)&&typeof e.requestId==`string`&&ye(e.phase)}function Te(e){return!_(e)||typeof e.enabled!=`boolean`?!1:e.enabled===!0||Ie(e.reason)}function Ee(e){return typeof e.statementId!=`string`||typeof e.seatId!=`string`||!v(e.inputVersion)?!1:e.kind===`proposal`?!0:e.kind===`discussion`?ne(e.stance)&&typeof e.roundId==`string`&&typeof e.candidateId==`string`&&y(e.candidateRevision):e.kind===`followup_answer`&&typeof e.requestId==`string`&&typeof e.referenceStatementId==`string`&&(e.candidate===void 0||ve(e.candidate))}function De(e){return _(e)&&Ee(e)&&typeof e.preview==`string`}function Oe(e){return _(e)&&Array.isArray(e.items)&&e.items.every(De)&&(e.nextCursor===null||v(e.nextCursor))}function ke(e){return _(e)&&Ee(e)&&typeof e.text==`string`&&(e.nextOffset===null||v(e.nextOffset))&&(e.suggestion===void 0||typeof e.suggestion==`string`)}function Ae(e){return _(e)&&Ee(e)&&typeof e.text==`string`&&(e.suggestion===void 0||typeof e.suggestion==`string`)}function je(e){return _(e)&&ue(e.round)&&typeof e.scopeConfirmation==`string`&&b(e.materialStatementIds)&&ee(e.phase)&&(e.conclusion===void 0||de(e.conclusion))&&Array.isArray(e.seatProgress)&&e.seatProgress.every(le)&&ce(e.budget)}function Me(e){if(!_(e)||typeof e.markdown!=`string`||!_(e.package))return!1;let t=e.package;return v(t.readAt)&&pe(t.meeting)&&t.meeting.closedAt!==null&&Array.isArray(t.rounds)&&t.rounds.every(je)&&Array.isArray(t.statements)&&t.statements.every(Ae)&&Array.isArray(t.followups)&&t.followups.every(Se)}function Ne(e){return _(e)&&O(e.project)&&v(e.revision)&&(e.configuration===null||k(e.configuration))}function Pe(e){return _(e)&&re(e.project)&&v(e.revision)}function Fe(e){return _(e)&&typeof e.field==`string`&&typeof e.code==`string`&&a.has(e.code)&&typeof e.message==`string`}function Ie(e){return typeof e==`string`&&o.has(e)}function Le(e){return _(e)&&typeof e.projectId==`string`&&e.projectId.length>0}function Re(e){if(!_(e))return null;let t=e.orca;if(!_(t))return null;let n=t.plugin;return!_(n)||typeof n.request!=`function`?null:t}function A(e,t){if(!_(e))return{ok:!1,error:{code:`invalid_response`,message:`插件服务返回了无法解析的响应。`}};if(e.contractVersion!==1)return{ok:!1,error:{code:`contract_version_unsupported`,message:`插件接口版本不兼容（期望 v1，实际 ${String(e.contractVersion)}）。`}};if(e.ok===!0)return t(e.value)?{ok:!0,value:e.value}:{ok:!1,error:{code:`invalid_response`,message:`插件返回数据格式不符合预期，已停止加载。`}};if(e.ok===!1&&_(e.error)){let t=Ie(e.error.code)?e.error.code:`invalid_response`,n=typeof e.error.message==`string`&&e.error.message.length>0?e.error.message:`请求失败（${String(e.error.code??`unknown`)}）`,r=Array.isArray(e.error.fields)&&e.error.fields.every(Fe)?e.error.fields:void 0;return{ok:!1,error:r?{code:t,message:n,fields:r}:{code:t,message:n}}}return{ok:!1,error:{code:`invalid_response`,message:`插件响应缺少有效状态字段。`}}}function j(e){if(e instanceof Error){let t=_(e)&&typeof e.code==`string`?e.code:``;return{code:`transport_error`,message:(t?`${e.message}（${t}）`:e.message)||`与插件后台通信失败或结果不明。`}}return{code:`transport_error`,message:typeof e==`string`&&e.length>0?e:`与插件后台通信失败或结果不明。`}}function ze(n){return{async readIntegration(){try{return C(await n.plugin.request(i.read))}catch(e){return{ok:!1,error:j(e)}}},async planIntegration(e){if(e!==`install`&&e!==`remove`)return{ok:!1,error:{code:`invalid_input`,message:`安装计划操作类型无效。`}};try{let t={operation:e};return w(await n.plugin.request(i.plan,t),e)}catch(e){return{ok:!1,error:j(e)}}},async applyIntegration(e){if(typeof e!=`string`||e.trim().length===0||e.length>128)return{ok:!1,error:{code:`invalid_input`,message:`缺少有效的安装计划标识。`}};try{let t={planId:e};return C(await n.plugin.request(i.apply,t))}catch(e){return{ok:!1,error:j(e)}}},async removeIntegration(e){if(typeof e!=`string`||e.trim().length===0||e.length>128)return{ok:!1,error:{code:`invalid_input`,message:`缺少有效的移除计划标识。`}};try{let t={planId:e};return T(await n.plugin.request(i.remove,t))}catch(e){return{ok:!1,error:j(e)}}},async readPanel(){try{return A(await n.plugin.request(e.readPanel),_e)}catch(e){return{ok:!1,error:j(e)}}},async readConfiguration(){try{return A(await n.plugin.request(e.readConfiguration),Ne)}catch(e){return{ok:!1,error:j(e)}}},async saveConfiguration(t){try{return A(await n.plugin.request(e.saveConfiguration,t),Pe)}catch(e){return{ok:!1,error:j(e)}}},async listAvailableAgents(){try{return A(await n.plugin.request(e.listAvailableAgents),ae)}catch(e){return{ok:!1,error:j(e)}}},async listStatements(t){try{return A(await n.plugin.request(e.listStatements,t),Oe)}catch(e){return{ok:!1,error:j(e)}}},async readStatement(t){try{return A(await n.plugin.request(e.readStatement,t),ke)}catch(e){return{ok:!1,error:j(e)}}},async readMeeting(t,r){try{let i=r?{meetingId:t,roundId:r}:{meetingId:t};return A(await n.plugin.request(e.readMeeting,i),pe)}catch(e){return{ok:!1,error:j(e)}}},async readDecisionPackage(t){try{return A(await n.plugin.request(e.readDecisionPackage,{meetingId:t}),Me)}catch(e){return{ok:!1,error:j(e)}}},async listHistory(t={}){try{return A(await n.plugin.request(e.listHistory,t),ge)}catch(e){return{ok:!1,error:j(e)}}},async followupCapability(t){try{return A(await n.plugin.request(e.followupCapability,t),Te)}catch(e){return{ok:!1,error:j(e)}}},async submitFollowup(t){try{return A(await n.plugin.request(e.submitFollowup,t),we)}catch(e){return{ok:!1,error:j(e)}}},async listFollowups(t){try{return A(await n.plugin.request(e.listFollowups,t),Ce)}catch(e){return{ok:!1,error:j(e)}}},async readFollowup(t){try{return A(await n.plugin.request(e.readFollowup,t),Se)}catch(e){return{ok:!1,error:j(e)}}},subscribePanelChanged(e){return typeof n.plugin.on==`function`?n.plugin.on(t,t=>{Le(t)&&e(t)}):{dispose(){}}}}}var Be=[{id:`general`,label:`综合分析`,roleText:`综合分析：权衡整体方案、关键取舍与落地路径。`},{id:`architect`,label:`架构设计`,roleText:`架构设计：关注系统边界、模块职责与长期可演进性。`},{id:`engineer`,label:`工程实现`,roleText:`工程实现：评估实现复杂度、代码改动、测试与交付成本。`},{id:`reviewer`,label:`风险/反方评审`,roleText:`风险与反方评审：主动质疑前提假设，找出边界漏洞与失败模式。`},{id:`ops`,label:`运维可靠性`,roleText:`运维可靠性：关注故障恢复、并发一致性、可观测性与上线回滚。`}],Ve=Be[0];function He(e){return Be.find(t=>t.id===e)}function Ue(e){if(!e)return`custom`;for(let t of Be)if(e===t.roleText||e===t.label)return t.id;return`custom`}function We(e){let t=Ue(e);if(t!==`custom`)return{presetId:t,badgeLabel:He(t).label,previewText:``};let n=e.replace(/\s+/g,` `).trim();return{presetId:`custom`,badgeLabel:n?`自定义`:`未设角色`,previewText:n.length>26?`${n.slice(0,26)}…`:n}}var Ge={claude:`i-agent-claude`,codex:`i-agent-codex`,omp:`i-agent-omp`,antigravity:`i-agent-antigravity`};function Ke(e){return Ge[e.trim().toLowerCase()]??`i-agent-generic`}function qe(e,t){let n=new Set(t),r=e.trim().toLowerCase().replace(/[^a-z0-9_-]+/g,`-`).replace(/^-+|-+$/g,``).slice(0,40)||`seat`,i=1;for(;n.has(`${r}-${i}`);)i+=1;return`${r}-${i}`}function Je(e,t){let n=e.trim()||`新席位`,r=new Set;for(let e of t)r.add(e.trim());if(!r.has(n))return n;let i=2;for(;r.has(`${n} ${i}`);)i+=1;return`${n} ${i}`}var Ye={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function M(e){return e.replace(/[&<>"']/g,e=>Ye[e]??e)}function Xe(e,t=``){return`<svg class="icon ${t}" aria-hidden="true"><use href="#i-${e}"/></svg>`}function Ze(e,t){let n=Ke(e);return`<span class="agent-badge" aria-hidden="true" title="${M(t)}"><svg class="agent-icon"><use href="#${n}"/></svg></span>`}function Qe(e){return e.replace(/^#{1,6}\s+/,``).replace(/^>\s?/,``).replace(/^[-*+]\s+/,``).replace(/^\d+\.\s+/,``).replace(/\*\*([^*]+)\*\*/g,`$1`).replace(/`([^`]+)`/g,`$1`).replace(/\s+/g,` `).trim()}function $e(e){let t=/^(`{3,})([^`]*)$/.exec(e);if(t&&t[1]){let e=(t[2]??``).trim(),n=e?e.split(/\s+/,1)[0]??``:``;return{char:"`",length:t[1].length,lang:n}}let n=/^(~{3,})(.*)$/.exec(e);if(n&&n[1]){let e=(n[2]??``).trim(),t=e?e.split(/\s+/,1)[0]??``:``;return{char:`~`,length:n[1].length,lang:t}}return null}function et(e,t,n){let r=(t==="`"?/^(`{3,})\s*$/:/^(~{3,})\s*$/).exec(e);return!!(r&&r[1]&&r[1].length>=n)}function tt(e){let t=e.replace(/\r\n/g,`
`).trim();if(!t)return{headline:`（暂无正文内容）`,excerpt:``};let n=[],r=null,i=0;for(let e of t.split(`
`)){let t=e.trim();if(r===null){let e=$e(t);if(e){r=e.char,i=e.length;continue}}else{et(t,r,i)&&(r=null,i=0);continue}if(!t)continue;let a=Qe(t);a&&n.push(a)}if(n.length===0){let e=dt(t.replace(/\s+/g,` `),110);return{headline:e.truncated?`${e.preview}…`:e.preview,excerpt:``}}let a=n[0],o=1;a.length<=14&&n.length>1&&(a=`${a}：${n[1]}`,o=2);let s=dt(a,56),c=s.truncated?`${s.preview}…`:s.preview,l=((s.truncated?a.slice(s.preview.length).trim():``)+(n.length>o?`${s.truncated?` `:``}${n.slice(o).join(` `)}`:``)).trim();if(!l)return{headline:c,excerpt:``};let u=dt(l,108);return{headline:c,excerpt:u.truncated?`${u.preview}…`:u.preview}}function nt(e){return M(e).split(/(`[^`]+`)/g).map(e=>e.length>=2&&e.startsWith("`")&&e.endsWith("`")?`<code>${e.slice(1,-1)}</code>`:e.replace(/\*\*([^*]+)\*\*/g,`<strong>$1</strong>`)).join(``)}function rt(e){let t=e.replace(/\r\n/g,`
`).split(`
`),n=[],r=null,i=0,a=``,o=[],s=null,c=[],l=()=>{c.length!==0&&(n.push(`<p>${c.map(nt).join(`<br>`)}</p>`),c=[])},u=()=>{s&&=(n.push(`</${s}>`),null)},d=()=>{let e=a?`<div class="md-code-lang">${M(a)}</div>`:``;n.push(`<div class="md-code-block">${e}<pre><code>${M(o.join(`
`))}</code></pre></div>`),r=null,i=0,a=``,o=[]};for(let e of t){let t=e.trim();if(r===null){let e=$e(t);if(e){l(),u(),r=e.char,i=e.length,a=e.lang,o=[];continue}}else{if(et(t,r,i)){d();continue}o.push(e);continue}if(!t){l(),u();continue}let f=/^#{1,6}\s+(.+)$/.exec(t);if(f&&f[1]){l(),u(),n.push(`<h3>${nt(f[1])}</h3>`);continue}if(t.startsWith(`>`)){l(),u();let e=t.replace(/^>\s?/,``);n.push(`<blockquote>${nt(e)}</blockquote>`);continue}let p=/^[-*+]\s+(.+)$/.exec(t);if(p&&p[1]){l(),s!==`ul`&&(u(),n.push(`<ul>`),s=`ul`),n.push(`<li>${nt(p[1])}</li>`);continue}let m=/^\d+\.\s+(.+)$/.exec(t);m&&m[1]?(l(),s!==`ol`&&(u(),n.push(`<ol>`),s=`ol`),n.push(`<li>${nt(m[1])}</li>`)):(u(),c.push(t))}return l(),u(),r!==null&&d(),n.join(``)}function it(e){let t=We(e.role),n=e.loadedText===null?e.preview:e.loadedText,r=e.loadedText!==null&&e.nextOffset!==null,i,a=`status-pill`;if(e.kind===`discussion`&&e.stance){let t=lt(e.stance);a=`status-pill ${t.badgeClass}`,i=`<span class="stance-pill ${t.badgeClass}">${M(t.label)}</span>`}else e.kind===`followup_answer`?(a=`status-pill is-info`,i=`<span class="stance-pill is-info">定向回答</span>`):i=`<span class="stance-pill">首轮提案</span>`;let o=/^交叉讨论\s*·\s*第\s*(\d+)(?:\/\d+)?\s*轮/.exec(e.roundLabel),s=o?`R${o[1]}${e.candidateRevision===void 0?``:` · 第 ${e.candidateRevision} 版`}`:e.roundLabel===`首轮独立提案`?`首轮提案`:e.roundLabel,c=e.pagerTotal>1?`<div class="reader-pager">
          <button type="button" class="orca-icon-btn" data-action="step-reader" data-delta="-1" title="上一位席位 (←)" aria-label="上一位席位" ${e.prevStatementId?``:`disabled`}>${Xe(`chevron-left`)}</button>
          <span class="reader-pager-index">${e.pagerIndex+1}/${e.pagerTotal}</span>
          <button type="button" class="orca-icon-btn" data-action="step-reader" data-delta="1" title="下一位席位 (→)" aria-label="下一位席位" ${e.nextStatementId?``:`disabled`}>${Xe(`chevron`)}</button>
        </div>`:``,l=e.suggestion?`<section class="reader-suggestion-callout">
        <strong>${Xe(`alert`)}<span>修改建议</span></strong>
        <p>${M(e.suggestion)}</p>
      </section>`:``,u=e.loadingFullText&&e.loadedText===null?`<p class="proposal-loading" role="status">正在读取完整发言…</p>`:``,d=e.textLoadError?`<div class="proposal-inline-error" role="alert">
        <span>${M(e.textLoadError)}</span>
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-statement-more" data-statement-id="${M(e.statementId)}">重试</button>
      </div>`:``,f=r?`<div class="reader-more-row">
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-statement-more" data-statement-id="${M(e.statementId)}" ${e.loadingFullText?`disabled`:``}>
          ${Xe(`refresh`)}<span>${e.loadingFullText?`加载中…`:`加载后续正文`}</span>
        </button>
      </div>`:``,p=e.canAskFollowup?`<button type="button" class="orca-btn orca-btn-outline is-compact ${e.targetedForFollowup?`is-targeted`:``}" data-action="ask-followup" data-statement-id="${M(e.statementId)}">
        ${Xe(`reply`)}<span>${e.targetedForFollowup?`正在引用此发言`:`请成员回应`}</span>
      </button>`:e.followupDisabledNote?`<span class="proposal-disabled-note">${M(e.followupDisabledNote)}</span>`:``;return`<section class="statement-reader ${e.highlighted?`is-highlighted`:``}" id="stmt-${M(e.statementId)}" data-statement-id="${M(e.statementId)}" data-seat-id="${M(e.seatId)}" data-statement-kind="${e.kind}" aria-label="发言全文阅读" tabindex="-1">
    <div class="reader-topbar">
      <button type="button" class="reader-back-btn" data-action="close-reader">
        ${Xe(`chevron-left`)}<span>返回列表</span>
      </button>
      <span class="${a} reader-round-pill">${M(s)}</span>
      ${c}
    </div>
    <article class="reader-body">
      <header class="reader-author-card">
        <div class="reader-author-left">
          ${Ze(e.agentId,e.agentLabel)}
          <div class="reader-author-meta">
            <span class="reader-author-name">${M(e.authorName||e.agentLabel)}</span>
            <span class="reader-author-sub">${M(t.badgeLabel)} · ${M(e.roundLabel)}</span>
          </div>
        </div>
        ${i}
      </header>
      ${e.followupContextHtml??``}
      ${l}
      ${u}
      ${d}
      <div class="md-content">${rt(n)}</div>
      ${f}
    </article>
    <div class="reader-footer">
      <span class="reader-hint">${e.pagerTotal>1?`支持 ← / → 切换席位 · Esc 返回`:`按 Esc 返回列表`}</span>
      ${p}
    </div>
  </section>`}var at={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function N(e){return e.replace(/[&<>"']/g,e=>at[e]??e)}function ot(e,t=``){return`<svg class="icon ${t}" aria-hidden="true"><use href="#i-${e}"/></svg>`}function st(e,t,n=!0){let r=Ke(e);return`<span class="agent-badge${n?` is-sm`:``}" aria-hidden="true" title="${N(t)}"><svg class="agent-icon"><use href="#${r}"/></svg></span>`}function ct(e){switch(e){case`answered`:return{kind:`submitted`,text:`已提交`};case`reserved`:case`dispatched`:return{kind:`waiting`,text:`等待回报`};case`failed`:case`unknown`:return{kind:`attention`,text:`需要处理`};default:return{kind:`undispatched`,text:`未派发`}}}function lt(e){switch(e){case`endorse`:return{badgeClass:`is-ok`,label:`认可`};case`object`:return{badgeClass:`is-error`,label:`反对`};default:return{badgeClass:`is-muted`,label:`弃权`}}}function ut(e,t,n){let r=typeof n==`number`&&Number.isSafeInteger(n)&&n>=1;switch(e){case`proposals_running`:return{pillText:`首轮提案中`,pillClass:`status-pill is-working`,footerMeta:`首轮独立提案进行中`};case`proposals_complete`:return{pillText:`首轮已收齐`,pillClass:`status-pill is-ok`,footerMeta:`待进入交叉讨论`};case`discussion_running`:{let e=t?r?`${t}/${n}`:`${t}`:``;return{pillText:e?`交叉第 ${e} 轮`:`交叉讨论中`,pillClass:`status-pill is-working`,footerMeta:e?`交叉讨论第 ${e} 轮进行中`:`交叉讨论进行中`}}case`consensus`:return{pillText:`已达成共识`,pillClass:`status-pill is-ok`,footerMeta:`全体在场成员已认可`};case`disagreement`:return{pillText:`存在分歧`,pillClass:`status-pill is-warn`,footerMeta:`未达成全员共识`};case`needs_attention`:return{pillText:`需要处理`,pillClass:`status-pill is-warn`,footerMeta:`部分席位待原主持核对`};case`stopped`:return{pillText:`已停止`,pillClass:`status-pill`,footerMeta:`会议已停止（只读）`};default:return{pillText:`待派发`,pillClass:`status-pill`,footerMeta:`成员尚未派发`}}}function dt(e,t){if(t<=0)return{preview:``,truncated:e.length>0};if(e.length<=t)return{preview:e,truncated:!1};let n=t,r=e.charCodeAt(n-1);return r>=55296&&r<=56319&&--n,{preview:e.slice(0,n),truncated:!0}}function ft(e){switch(e){case`submitted`:return`status-ok`;case`waiting`:return`status-working`;case`attention`:return`status-warn`;default:return`status-idle`}}function pt(e){return e.length===0?``:`<nav class="round-stepper" aria-label="会议轮次进度">${e.map((e,t)=>{let n=t>0?`<span class="step-line" aria-hidden="true"></span>`:``,r=e.status===`done`?`is-done`:e.status===`warn`?`is-warn`:e.status===`working`?`is-working`:``;return`${n}<button type="button" class="step-btn"${e.key===`conclusion`?` id="tab-conclusion"`:t===0?` id="tab-discussion"`:``} data-action="select-round-step" data-round-key="${N(e.key)}" ${e.active?`aria-current="step"`:``} ${e.disabled?`disabled`:``} title="${N(e.fullLabel)}">
        <span class="step-dot ${r}" aria-hidden="true"></span>
        <span>${N(e.shortLabel)}</span>
      </button>`}).join(``)}</nav>`}function mt(e){return`<div class="member-compact-pills" role="list" aria-label="会议成员状态">${e.map(e=>`<span class="member-compact-pill" role="listitem" title="${N(`${e.displayName} · ${e.statusText}`)}">
        <span class="status-dot ${ft(e.statusKind)}" aria-hidden="true"></span>
        <span>${N(e.displayName)}</span>
      </span>`).join(``)}</div>`}function ht(e){let t=We(e.role),n=e.statusKind===`attention`?`is-warn`:e.statusKind===`waiting`?`is-working`:`is-muted`,r=e.statusKind===`attention`?`派发失败或回报状态不明，请在原主持终端核对。`:e.statusKind===`waiting`?`正在准备正式发言，入库后将自动显示摘要。`:`尚未派发任务。`,i=e.statusKind===`waiting`?`<div class="skeleton-line"></div><div class="skeleton-line is-short"></div>`:``;return`<article class="digest-row is-waiting" data-meeting-seat-id="${N(e.seatId)}">
    <div class="digest-head">
      <div class="digest-author">
        ${st(e.agentId,e.agentLabel,!0)}
        <div class="digest-author-info">
          <span class="digest-name">${N(e.displayName||e.agentLabel)}</span>
          <span class="digest-role">${N(t.badgeLabel)}</span>
        </div>
      </div>
      <span class="stance-pill ${n}">${N(e.statusText)}</span>
    </div>
    ${i}
    <p class="digest-excerpt">${N(r)}</p>
  </article>`}function gt(e){let t=We(e.role),n=tt(e.loadedText===null?e.preview:e.loadedText),r;if(e.kind===`discussion`&&e.stance){let t=lt(e.stance);r=`<div class="proposal-meta-group">
      ${e.candidateRevision===void 0?``:`<span class="proposal-rev-tag">第 ${e.candidateRevision} 版</span>`}
      <span class="stance-pill ${t.badgeClass}">${N(t.label)}</span>
    </div>`}else r=e.kind===`followup_answer`?`<div class="proposal-meta-group">
      ${e.candidateRevision===void 0?``:`<span class="proposal-rev-tag">第 ${e.candidateRevision} 版</span>`}
      <span class="stance-pill is-info">定向回答</span>
    </div>`:`<span class="stance-pill">首轮提案</span>`;let i=e.suggestion?`<div class="digest-suggestion-strip"><strong>建议</strong><span>${N(e.suggestion)}</span></div>`:``,a=e.canAskFollowup?`<button type="button" class="proposal-ask-btn ${e.targetedForFollowup?`is-targeted`:``}" data-action="ask-followup" data-statement-id="${N(e.statementId)}">
        ${ot(`reply`)}
        <span>${e.targetedForFollowup?`正在引用此发言`:`请成员回应`}</span>
      </button>`:e.followupDisabledNote?`<span class="proposal-disabled-note">${N(e.followupDisabledNote)}</span>`:``;return`<article class="digest-row ${e.highlighted?`is-highlighted`:``} ${e.targetedForFollowup?`is-targeted`:``}" id="stmt-${N(e.statementId)}" data-statement-id="${N(e.statementId)}" data-seat-id="${N(e.seatId)}" data-statement-kind="${e.kind}" tabindex="-1">
    <button type="button" class="digest-row-trigger" data-action="open-reader" data-statement-id="${N(e.statementId)}">
      <div class="digest-head">
        <div class="digest-author">
          ${st(e.agentId,e.agentLabel,!0)}
          <div class="digest-author-info">
            <span class="digest-name">${N(e.authorName||e.agentLabel)}</span>
            <span class="digest-role ${t.presetId===`custom`?`is-custom`:``}">${N(t.badgeLabel)}</span>
          </div>
        </div>
        ${r}
      </div>
      <p class="digest-headline">${N(n.headline)}</p>
      ${n.excerpt?`<p class="digest-excerpt">${N(n.excerpt)}</p>`:``}
      ${i}
    </button>
    ${e.followupContextHtml??``}
    <div class="digest-foot">
      <button type="button" class="digest-read-btn" data-action="open-reader" data-statement-id="${N(e.statementId)}">
        <span>阅读全文</span>
        ${ot(`chevron`,`digest-read-arrow`)}
      </button>
      ${a}
    </div>
  </article>`}var _t={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function P(e){return e.replace(/[&<>"']/g,e=>_t[e]??e)}function vt(e,t){let n=Ke(e);return`<span class="agent-badge is-sm" aria-hidden="true" title="${P(t)}"><svg class="agent-icon"><use href="#${n}"/></svg></span>`}function yt(e){switch(e){case`endorse`:return`is-ok`;case`oppose`:return`is-error`;case`reserve`:return`is-warn`;default:return`is-muted`}}function bt(e){let t=`第 ${e.revisionNumber} 版`,n=e.isSuperseded?`<span class="candidate-rev-tag is-superseded">已被新版本替代</span>`:e.isCurrent?`<span class="candidate-rev-tag is-current">当前讨论版</span>`:``,r=e.positions.length===0?`<p class="candidate-empty-note">尚无针对此版本的明确表态记录。</p>`:`<div class="position-list">${e.positions.map(e=>{let t=yt(e.stance),n=e.sourceStatementId?`<button type="button" class="source-jump-link" data-action="locate-statement" data-statement-id="${P(e.sourceStatementId)}">查看依据</button>`:``;return`<div class="position-row" data-seat-id="${P(e.seatId)}">
              <div class="position-row-head">
                <span class="position-seat">
                  ${vt(e.agentId,e.agentLabel)}
                  <span class="position-seat-name">${P(e.seatName)}</span>
                </span>
                <span class="position-right">
                  <span class="stance-pill ${t}">${P(e.stanceLabel)}</span>
                  ${n}
                </span>
              </div>
              ${e.reason?`<p class="position-reason">${P(e.reason)}</p>`:``}
              ${e.suggestion?`<p class="position-suggestion"><strong>建议：</strong>${P(e.suggestion)}</p>`:``}
            </div>`}).join(``)}</div>`,i=e.sources&&e.sources.length>0?`<div class="candidate-sources" aria-label="来源发言">
          <span class="candidate-sources-label">来源：</span>
          ${e.sources.map(e=>`<button type="button" class="source-jump-link" data-action="locate-statement" data-statement-id="${P(e.statementId)}">${P(e.label)}</button>`).join(``)}
        </div>`:``;return`<article class="candidate-card ${e.isSuperseded?`is-superseded`:``}" data-candidate-revision="${e.revisionNumber}">
    <header class="candidate-head">
      <div class="candidate-title-group">
        <strong class="candidate-title">${P(e.title)}</strong>
        <span class="candidate-rev-badge">${P(t)}</span>
        ${n}
      </div>
    </header>
    ${e.summary?`<p class="candidate-summary">${P(e.summary)}</p>`:``}
    ${i}
    ${r}
  </article>`}function xt(e){return e.length===0?`<section class="candidates-section" aria-label="候选方案">
      <div class="section-divider">候选方案</div>
      <div class="empty-timeline-card" role="status">
        <p>当前尚未形成明确的候选方案修订。</p>
      </div>
    </section>`:`<section class="candidates-section" aria-label="候选方案">
    <div class="section-divider">候选方案（${e.length}）</div>
    <div class="candidate-list">${e.map(bt).join(``)}</div>
  </section>`}var St={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function F(e){return e.replace(/[&<>"']/g,e=>St[e]??e)}function Ct(e){return`<svg class="icon" aria-hidden="true"><use href="#i-${e}"/></svg>`}function wt(e,t){let n=Ke(e);return`<span class="agent-badge is-sm" aria-hidden="true" title="${F(t)}"><svg class="agent-icon"><use href="#${n}"/></svg></span>`}function Tt(e){return`<ul class="conclusion-list">${e.map(e=>{let t=e.sourceStatementId?`<button type="button" class="source-jump-link" data-action="locate-statement" data-statement-id="${F(e.sourceStatementId)}">${F(e.sourceLabel??`查看来源`)}</button>`:e.sourceLabel?`<span class="conclusion-source-tag">${F(e.sourceLabel)}</span>`:``;return`<li><span>${F(e.text)}</span>${t}</li>`}).join(``)}</ul>`}function Et(e){let t=`conclusion-banner is-info`,n=`round`;e.outcome===`consensus`?(t=`conclusion-banner is-ok`,n=`check`):e.outcome===`diverged`||e.outcome===`needs_attention`?(t=`conclusion-banner is-warn`,n=`alert`):e.outcome===`stopped`&&(t=`conclusion-banner is-muted`,n=`lock`);let r=e.endorsingSeats&&e.endorsingSeats.length>0?`<div class="endorsement-list">${e.endorsingSeats.map(e=>`<span class="endorsement-chip">${wt(e.agentId,e.agentLabel)}${Ct(`check`)}<span>${F(e.seatName)}</span></span>`).join(``)}</div>`:``,i=e.finalCandidateTitle?`<section class="conclusion-block">
        <h3>${e.outcome===`consensus`?`最终方案`:`当前聚焦方案`} · ${F(e.finalCandidateTitle)}${e.finalCandidateRevision===void 0?``:`（第 ${e.finalCandidateRevision} 版）`}</h3>
        ${e.finalCandidateSummary?`<p class="conclusion-candidate-summary">${F(e.finalCandidateSummary)}</p>`:``}
        ${r}
      </section>`:``,a=e.unresolvedDisagreements.length>0?`<section class="conclusion-block">
          <h3>未解决分歧</h3>
          ${Tt(e.unresolvedDisagreements)}
        </section>`:``,o=e.actionItems.length>0?`<section class="conclusion-block">
          <h3>实施待办</h3>
          ${Tt(e.actionItems)}
        </section>`:``,s=e.hostSummary?`<section class="conclusion-block">
        <h3>原主持总结</h3>
        <div class="conclusion-host-summary">${F(e.hostSummary)}</div>
      </section>`:``,c=e.roundStopNote?`<p class="conclusion-footnote">${F(e.roundStopNote)}</p>`:``;return`<div class="conclusion-panel">
    <section class="${t}" role="${e.outcome===`needs_attention`||e.outcome===`diverged`?`alert`:`status`}">
      <div class="conclusion-banner-title">${Ct(n)}<strong>${F(e.bannerTitle)}</strong></div>
      <p>${F(e.bannerDetail)}</p>
    </section>
    ${i}
    ${a}
    ${o}
    ${s}
    ${c}
  </div>`}var Dt=n.min,Ot=n.max,kt={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function At(e){return e.replace(/[&<>"']/g,e=>kt[e]??e)}function jt(e,t=``){return`<svg class="icon ${t}" aria-hidden="true"><use href="#i-${e}"/></svg>`}var Mt=[1,2,3,5];function Nt(e,t=Dt,n=Ot){let r=e.trim();if(r.length===0)return{ok:!1,message:`请输入 ${t}–${n} 之间的整数。`};if(!/^[+-]?\d+$/.test(r))return{ok:!1,message:`请输入整数（不允许小数或非数字），范围 ${t}–${n}。`};let i=Number(r);return!Number.isSafeInteger(i)||i<t||i>n?{ok:!1,message:`最多交叉讨论轮数需在 ${t}–${n} 之间。`}:{ok:!0,value:i}}function Pt(e,t){return typeof t==`number`&&Number.isSafeInteger(t)&&t>=1?`交叉第 ${e}/${t} 轮`:`交叉第 ${e} 轮`}function Ft(e,t,n){return`交叉讨论 · ${typeof n==`number`&&Number.isSafeInteger(n)&&n>=1?`第 ${e}/${n} 轮`:`第 ${e} 轮`}（第 ${t} 版）`}function It(e,t){return typeof e==`number`&&typeof t==`number`&&Number.isSafeInteger(t)&&t>=1&&e>=t}function Lt(e){return(e.allocatedCallLimit??0)+e.additionalCallLimit}function Rt(e){let t=e.min??Dt,n=e.max??Ot,r=e.errorHtml.length>0,i=e.effectiveValue===null?`需修正`:`最多 ${e.effectiveValue} 轮`,a=e.disabled||e.effectiveValue!==null&&e.effectiveValue<=t,o=e.disabled||e.effectiveValue!==null&&e.effectiveValue>=n,s=Mt.filter(e=>e>=t&&e<=n).map(t=>`<button type="button" class="round-preset-btn ${e.effectiveValue===t?`is-active`:``}" data-action="set-max-rounds" data-rounds="${t}" aria-pressed="${String(e.effectiveValue===t)}" ${e.disabled?`disabled`:``}>${t} 轮</button>`).join(``);return`<details class="constraints-fold discussion-settings-fold" ${e.open||r?`open`:``} data-fold-id="discussion-settings">
    <summary class="discussion-settings-summary">
      <span class="disclosure-summary-left">${jt(`chevron`,`disclosure-chevron`)}<span>讨论设置</span></span>
      <span class="discussion-settings-value ${r?`is-invalid`:``}" id="discussion-rounds-summary">${At(i)}</span>
    </summary>
    <div class="field-group constraints-fold-body">
      <div class="round-limit-row">
        <label class="field-label" for="config-max-rounds">最多交叉讨论轮数</label>
        <div class="round-stepper" role="group" aria-label="增减最多交叉讨论轮数">
          <button type="button" class="round-stepper-btn" data-action="step-max-rounds" data-delta="-1" aria-label="减少 1 轮" ${a?`disabled`:``}>${jt(`minus`)}</button>
          <input class="orca-input round-limit-input ${r?`is-invalid`:``}" id="config-max-rounds" name="${At(e.fieldName)}" type="number" inputmode="numeric" min="${t}" max="${n}" step="1" value="${At(e.rawInputValue)}" aria-describedby="config-max-rounds-help" aria-invalid="${String(r)}" ${e.disabled?`disabled`:``}>
          <button type="button" class="round-stepper-btn" data-action="step-max-rounds" data-delta="1" aria-label="增加 1 轮" ${o?`disabled`:``}>${jt(`plus`)}</button>
        </div>
      </div>
      <div class="round-controls-row">
        <div class="round-presets" role="group" aria-label="常用轮数快选">${s}</div>
      </div>
      <p class="field-help" id="config-max-rounds-help">首轮独立提案不计入；仅作本场讨论轮数上限，不等于模型调用预算。</p>
      <span class="field-error-slot" data-error-for="${At(e.fieldName)}">${e.errorHtml}</span>
    </div>
  </details>`}var zt=r;function I(e,t){switch(e){case`permission_required`:return`当前插件未获自动提醒原主持权限，暂不可直接追问（需获批候选包启用）。`;case`followup_scope_denied`:return`本场会议未授予面板追问范围，不可在面板提交追问。`;case`discussion_not_ready`:return`首轮独立提案尚未收齐，盲提阶段暂不可定向追问。`;case`input_version_stale`:return`该发言属于较早版本，仅支持对当前版本的正式发言发起追问。`;case`meeting_closed`:return`会议已关闭归档，历史记录仅供只读回看。`;case`meeting_stopped`:return`会议已停止，不可再提交新的定向追问。`;case`budget_required`:case`budget_exhausted`:return`当前调用预算已用尽或未授权，需在原主持对话确认后再继续。`;case`followup_pending`:case`meeting_in_flight`:return`目标席位当前正在处理任务，请等待回报后再试。`;case`concurrency_limit`:return`已达当前并发上限，需等待在途任务完成后再派发。`;case`reminder_unavailable`:return`当前无法自动提醒原主持，请在原主持对话核对。`;case`host_binding_required`:case`host_binding_expired`:case`host_binding_unverified`:return`原主持会话状态待核验，暂不可自动提醒。`;case`not_implemented`:return`当前版本尚未启用面板定向追问。`;case`member_failed`:return`目标席位执行失败，请在原主持终端核对。`;case`followup_timeout`:return`提交或响应超时，状态不明；请先刷新核对，切勿新建请求重复提交。`;case`receipt_pending`:case`transport_error`:return`提交结果不明，草稿与原请求已保留；请刷新核对或按原请求重试。`;case`request_id_conflict`:return`该请求编号与历史内容冲突，请取消后重新发起。`;default:return t||`当前暂不可提交定向追问，请刷新核对会议状态。`}}function Bt(e,t,n){return e===`queued`?t===`sent`?{label:`已排队`,detail:`已持久化排队；提醒信件已送达 Orca 收件箱，待原主持读取后按序派发（尚未派发给成员）。`,reminderWarning:null}:t===`failed`?{label:`已排队`,detail:`已持久化排队，等待原主持按序派发。`,reminderWarning:`自动提醒原主持失败，请在原主持对话核对排队记录。`}:t===`unknown`?{label:`已排队`,detail:`已持久化排队，等待原主持按序派发。`,reminderWarning:`提醒原主持结果不明，请在原主持对话核对，切勿重复提交。`}:{label:`已排队`,detail:n?`已持久化排队（${I(n)}）`:`已持久化排队，等待原主持受理并按序派发。`,reminderWarning:null}:e===`reserved`?{label:`等待派发`,detail:`原主持已受理并预留额度，正在准备向目标席位派发。`,reminderWarning:null}:e===`dispatched`?{label:`已派发`,detail:`目标席位已正式收到任务，等待校验正式回答入库。`,reminderWarning:null}:e===`answered`?{label:`已回答`,detail:`正式回答已入库（不替代常规发言或共识认可票）。`,reminderWarning:null}:e===`unknown`?{label:`需要处理`,detail:n?I(n):`派发或回报结果不明，已暂停自动重试；请在原主持终端核对。`,reminderWarning:null}:e===`failed`?{label:`需要处理`,detail:n?I(n):`成员执行失败，原追问记录已保留。`,reminderWarning:null}:{label:`已取消`,detail:`该定向追问已取消，不再派发。`,reminderWarning:null}}function Vt(e){return e.phase===`queued`||e.phase===`reserved`||e.phase===`dispatched`}var Ht={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function L(e){return e.replace(/[&<>"']/g,e=>Ht[e]??e)}function Ut(e,t=``){return`<svg class="icon ${t}" aria-hidden="true"><use href="#i-${e}"/></svg>`}function Wt(e,t,n=!1){let r=Ke(e);return`<span class="agent-badge${n?` is-sm`:``}" aria-hidden="true" title="${L(t)}"><svg class="agent-icon"><use href="#${r}"/></svg></span>`}var Gt=0;function Kt(){let e=globalThis.crypto;return e&&typeof e.randomUUID==`function`?`fu-${e.randomUUID()}`:(Gt+=1,`fu-${Date.now().toString(36)}-${Gt.toString(36)}-${Math.random().toString(36).slice(2,8)}`)}function qt(e,t){if(e.length===0)return``;if(t){let n=e.find(e=>e.seatId!==t);if(n)return n.seatId}return e[0].seatId}function Jt(e,t,n,r){return e?e.scope.projectId===t&&e.scope.meetingId===n&&e.scope.inputVersion===r:!1}function Yt(e){return!!(e&&e.question.trim().length>0)}function Xt(e,t,n=Kt()){return{scope:e,requestId:n,targetSeatId:t,question:``,open:!0,pendingSwitchStatementId:null,submitting:!1,submitError:null}}function Zt(e){let t=dt(e.preview,110),n=t.truncated?`${t.preview}…`:t.preview;return`<button type="button" class="quote-ref" data-action="locate-statement" data-statement-id="${L(e.statementId)}">
    <span class="quote-ref-head">
      <span>引用 ${L(e.authorName)}</span>
      <span class="quote-ref-jump">定位原文</span>
    </span>
    <span class="quote-ref-excerpt">${L(n)}</span>
  </button>`}function Qt(e,t){let n=[];return t&&n.push(Zt(t)),e&&n.push(`<div class="msg-question-prompt"><strong>追问：</strong><span>${L(e)}</span></div>`),n.join(``)}function $t(e){switch(e){case`answered`:return`is-ok`;case`dispatched`:case`reserved`:return`is-working`;case`failed`:case`unknown`:return`is-warn`;default:return`is-muted`}}function en(e){let t=$t(e.statusKind),n=e.statusKind===`answered`?`check`:e.statusKind===`failed`||e.statusKind===`unknown`?`alert`:e.statusKind===`dispatched`||e.statusKind===`reserved`?`reply`:`clock`,r=e.answerStatementId?`<button type="button" class="source-jump-link" data-action="locate-statement" data-statement-id="${L(e.answerStatementId)}">查看回答</button>`:``,i=e.reminderWarning?`<p class="followup-reminder-warn" role="status">${Ut(`alert`)}<span>${L(e.reminderWarning)}</span></p>`:``;return`<article class="followup-card is-${e.statusKind}" tabindex="-1">
    <header class="followup-card-head">
      <span class="followup-target-group">
        ${Wt(e.targetAgentId,e.targetAgentLabel,!0)}
        <span class="followup-target-name">追问 → ${L(e.targetSeatName)}</span>
      </span>
      <span class="followup-head-right">
        <span class="stance-pill ${t}">${Ut(n)}<span>${L(e.statusLabel)}</span></span>
        ${r}
      </span>
    </header>
    ${e.quoteRef?Zt(e.quoteRef):``}
    <div class="followup-question">${L(e.question)}</div>
    ${e.statusDetail?`<p class="followup-meta">${L(e.statusDetail)}</p>`:``}
    ${i}
  </article>`}function tn(e){let{draft:t,seats:n,referenceQuote:r,pendingSwitchQuote:i,capabilityDisabledReason:a}=e;if(!t)return``;let o=!!t.submitError?.retrySameRequest,s=t.submitting||o;if(!t.open){if(!Yt(t))return``;let e=dt(t.question.trim(),48),n=e.truncated?`${e.preview}…`:e.preview;return`<div class="draft-restore-bar" id="followup-draft-restore" role="region" aria-label="已保留的追问草稿">
      <span class="draft-restore-text">草稿已保留（引用 ${L(r?r.authorName:`原发言`)}）：${L(n)}</span>
      <div class="draft-restore-actions">
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="resume-followup-draft">继续编辑</button>
        <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="discard-followup-draft" ${s?`disabled`:``}>丢弃</button>
      </div>
    </div>`}let c=``;if(t.pendingSwitchStatementId&&t.pendingSwitchStatementId!==t.scope.referenceStatementId){let e=r?r.authorName:`原发言`,t=i?i.authorName:`新发言`;c=`<div class="composer-switch-guard" role="alert">
      <p>当前草稿绑定在「${L(e)}」的发言。切换引用至「${L(t)}」会清空未提交内容：</p>
      <div class="composer-switch-actions">
        <button type="button" class="orca-btn orca-btn-solid is-compact" data-action="confirm-switch-followup">清空草稿并切换</button>
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="cancel-switch-followup">留在原引用</button>
      </div>
    </div>`}let l=o?null:a,u=t.submitError?`<div class="composer-inline-error" role="alert">
        <span>${L(t.submitError.message)}</span>
      </div>`:l?`<div class="composer-inline-note" role="status">
          <span>${L(l)}</span>
        </div>`:``,d=r?(()=>{let e=dt(r.preview,90);return`<strong>引用 ${L(r.authorName)}：</strong><span>${L(e.truncated?`${e.preview}…`:e.preview)}</span>`})():`<strong>已引用所选正式发言</strong>`,f=s,p=n.map(e=>{let n=We(e.role),r=t.targetSeatId===e.seatId,i=e.displayName||e.agentLabel,a=`${i}${e.displayName.trim()!==``&&e.displayName.trim()!==e.agentLabel.trim()?` · ${e.agentLabel}`:``}（${n.badgeLabel}）${e.busy?` · 忙碌`:``}`;return`<button type="button" class="target-seat-chip ${r?`is-selected`:``}" data-action="select-followup-target" data-seat-id="${L(e.seatId)}" aria-pressed="${String(r)}" title="${L(a)}" ${f?`disabled`:``}>
        ${Wt(e.agentId,e.agentLabel,!0)}
        <span class="target-seat-name">${L(i)}</span>
        <span class="target-seat-role">${L(n.badgeLabel)}</span>
        ${e.busy?`<span class="target-seat-busy">忙碌</span>`:``}
      </button>`}).join(``),m=!t.submitting&&!l&&t.targetSeatId.length>0&&t.question.trim().length>0,h=t.submitting?`提交中…`:t.submitError?.retrySameRequest?`重试原请求`:`提交追问`;return`<form class="composer" id="followup-form" aria-label="定向追问" novalidate>
    <div class="composer-head">
      <span class="composer-title">${Ut(`reply`)}<span>定向追问</span></span>
      <div class="composer-head-actions">
        <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="collapse-followup" title="收起并保留草稿（Esc）" ${t.submitting?`disabled`:``}>收起</button>
        <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="cancel-followup" title="取消并清空草稿" ${s?`disabled`:``}>取消</button>
      </div>
    </div>
    ${c}
    ${u}
    <div class="composer-quote">${d}</div>
    <div class="composer-target-section">
      <span class="composer-target-label" id="followup-target-label">点名目标</span>
      <div class="composer-target-chips" id="followup-target-seat" role="group" aria-labelledby="followup-target-label">
        ${p}
      </div>
    </div>
    <textarea class="orca-textarea composer-textarea" id="followup-question-input" name="question" rows="2" maxlength="${zt}" aria-label="追问内容" placeholder="输入具体追问内容…" ${s||l?`disabled`:``}>${L(t.question)}</textarea>
    <div class="composer-foot">
      <span class="composer-hint">仅目标席位回应 · Cmd/Ctrl+Enter · Esc 收起</span>
      <button type="submit" class="orca-btn orca-btn-solid is-compact" id="followup-submit-btn" ${m?``:`disabled`}>${Ut(`arrow`)}<span>${h}</span></button>
    </div>
  </form>`}var nn={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function R(e){return e.replace(/[&<>"']/g,e=>nn[e]??e)}function rn(e,t=``){return`<svg class="icon ${t}" aria-hidden="true"><use href="#i-${e}"/></svg>`}function an(e,t,n=`sm`){let r=Ke(e);return`<span class="agent-badge is-${n}" aria-hidden="true" title="${R(t)}"><svg class="agent-icon"><use href="#${r}"/></svg></span>`}function on(e){switch(e){case`answered`:return{key:`submitted`,label:`已提交`};case`reserved`:case`dispatched`:return{key:`waiting`,label:`思考中`};case`failed`:case`unknown`:return{key:`attention`,label:`需处理`};default:return{key:`pending`,label:`未派发`}}}function sn(e){switch(e){case`endorse`:return{key:`endorse`,label:`认可`};case`object`:return{key:`object`,label:`反对`};default:return{key:`abstain`,label:`弃权`}}}function cn(e){switch(e){case`endorse`:return`check`;case`object`:return`x`;case`submitted`:return`dot`;case`waiting`:return`loader`;case`attention`:return`alert`;default:return`minus`}}var ln=[`endorse`,`submitted`,`waiting`,`object`,`attention`,`abstain`,`pending`];function un(e){let t=e.seats.length;if(t===0)return``;let n=t>=7?`is-ultra`:t>=5?`is-dense`:``,r=t>=7?`xs`:`sm`,i={endorse:0,object:0,abstain:0,submitted:0,waiting:0,attention:0,pending:0,empty:0};for(let t of e.seats)i[t.stateKey]+=1;let a=ln.filter(e=>i[e]>0).map(e=>`<span class="hub-meter-seg is-${e}" style="flex-grow:${i[e]}"></span>`).join(``),o=e.seats.map(t=>{let{seat:n,stateKey:i,stateLabel:a}=t,o=e.selectedSeatId===n.seatId,s=!(!e.selectedSeatId||o),c=`${n.displayName}${n.roleLabel?`（${n.roleLabel}）`:``} · ${a}`;return`<button type="button"
        class="bus-seat-node ${o?`is-selected`:``} ${s?`is-dim`:``}"
        data-action="toggle-seat-filter"
        data-seat-id="${R(n.seatId)}"
        data-hover-seat="${R(n.seatId)}"
        data-wire-state="${i}"
        title="${R(c)}"
        aria-pressed="${String(o)}">
        ${an(n.agentId,n.agentLabel,r)}
        <span class="bus-seat-text">
          <span class="bus-seat-name">${R(n.displayName)}</span>
          <span class="bus-seat-state">
            <span class="mini-dot is-${i}" aria-hidden="true"></span>
            <span class="bus-seat-state-label">${R(a)}</span>
          </span>
        </span>
        <span class="mini-dot is-${i} bus-right-dot" aria-hidden="true"></span>
      </button>`}).join(``),s=e.selectedSeatId?e.seats.find(t=>t.seat.seatId===e.selectedSeatId)?.seat:void 0,c=s?`筛选中：${R(s.displayName)}`:`${t} 个席位汇入核心 · 点击可按席位筛选`,l=s?`<button type="button" class="filter-clear-btn" data-action="clear-seat-filter">恢复全部</button>`:``;return`<div class="bus-canvas ${n}" id="refra-bus-canvas" data-round-key="${R(e.roundKey)}" data-charge-epoch="${e.chargeEpoch}">
    <svg class="bus-wires" id="refra-bus-wires" aria-hidden="true"></svg>
    <div class="bus-seats-col">${o}</div>
    <div class="hub-core-chip" id="refra-hub-core">
      <div class="hub-core-top">
        ${rn(`refra`,`hub-core-icon`)}
        <span class="hub-core-num">${R(e.coreRatioText)}</span>
      </div>
      <span class="hub-core-sub">${R(e.coreSubLabel)}</span>
      <div class="hub-charge-meter" aria-hidden="true">${a}</div>
    </div>
  </div>
  <div class="hub-foot-bar">
    <span>${c}</span>
    ${l}
  </div>`}function dn(e){if(e.rows.length===0||e.columns.length===0)return``;let t=`<div class="matrix-col-head is-first">席位（${e.rows.length}）</div>${e.columns.map(e=>{let t=ln.filter(t=>e.counts[t]>0).map(t=>`<span class="col-ratio-seg is-${t}" style="flex-grow:${e.counts[t]}"></span>`).join(``);return`<div class="matrix-col-head ${e.isActive?`is-active`:``}">
        <span>${R(e.shortLabel)}</span>
        <span class="col-ratio-bar" aria-hidden="true">${t}</span>
      </div>`}).join(``)}`,n=e.rows.map(t=>{let{seat:n,cells:r}=t,i=e.selectedSeatId===n.seatId,a=!(!e.selectedSeatId||i);return`<button type="button" class="matrix-seat-btn ${i?`is-selected`:``} ${a?`is-dim`:``}" data-action="toggle-seat-filter" data-seat-id="${R(n.seatId)}" aria-pressed="${String(i)}">
        ${an(n.agentId,n.agentLabel,`sm`)}
        <span class="matrix-seat-meta">
          <span class="matrix-seat-name">${R(n.displayName)}</span>
          ${n.roleLabel?`<span class="matrix-seat-role">${R(n.roleLabel)}</span>`:``}
        </span>
      </button>`+r.map((t,n)=>{let r=!!e.columns[n]?.isActive,i=!!t.statementId,o=cn(t.stateKey);return`<button type="button"
            class="matrix-tile is-${t.stateKey} ${r?`is-current-col`:``} ${a?`is-dim`:``}"
            ${i?`data-action="open-reader" data-statement-id="${R(t.statementId)}" data-round-key="${R(t.roundKey)}"`:`disabled`}
            data-inspect="${R(t.inspectText)}"
            title="${R(t.inspectText)}"
            aria-label="${R(t.inspectText)}">
            ${rn(o)}
            ${t.flipped?`<span class="tile-flip-dot" title="较上一轮改变立场"></span>`:``}
          </button>`}).join(``)}).join(``),r=e.selectedSeatId?`<button type="button" class="filter-clear-btn" data-action="clear-seat-filter">恢复全部</button>`:e.hasUnloadedStatements?`<button type="button" class="filter-clear-btn" data-action="load-more-statements">加载更多</button>`:``;return`<div class="matrix-shell">
    <div class="matrix-scroll">
      <div class="matrix-grid" style="--round-cols:${e.columns.length}">
        ${t}
        ${n}
      </div>
    </div>
    <div class="matrix-inspect-bar">
      <span class="matrix-inspect-text" id="refra-matrix-inspect" data-default="${R(e.defaultInspectHtml)}">${e.defaultInspectHtml}</span>
      ${r}
    </div>
  </div>`}function fn(e){if(e.bus.seats.length===0)return``;let t=e.mode===`bus`,n=t?`${e.bus.roundLabel} · 扇入充能`:`跨轮立场矩阵`,r=t?`<button type="button" class="replay-btn" data-action="replay-charge" title="重播充能动效">
        ${rn(`zap`,`replay-icon`)}<span>重播</span>
      </button>`:``;return`<section class="visual-stage-card" aria-label="局势图形总览">
    <div class="visual-stage-head">
      <span class="visual-stage-title">${R(n)}</span>
      <div class="visual-head-right">
        ${r}
        <div class="visual-mode-mini" role="group" aria-label="切换图形模式">
          <button type="button" class="visual-mode-btn" data-action="set-visual-mode" data-visual-mode="bus" aria-pressed="${String(t)}">拓扑</button>
          <button type="button" class="visual-mode-btn" data-action="set-visual-mode" data-visual-mode="matrix" aria-pressed="${String(!t)}">矩阵</button>
        </div>
      </div>
    </div>
    ${t?un(e.bus):dn(e.matrix)}
  </section>`}var pn=new Set([`followup_pending`,`meeting_in_flight`,`concurrency_limit`]),mn={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function z(e){return e.replace(/[&<>"']/g,e=>mn[e]??e)}function B(e,t=``){return`<svg class="icon ${t}" aria-hidden="true"><use href="#i-${e}"/></svg>`}function V(e,t){let n=e.find(e=>e.id===t);return n?n.name:t}function hn(e){return e===`object`?`oppose`:e}function gn(e){return`round:${e}`}function _n(e,t,n){let r=n.kind===`discussion`?n.roundId:n.kind===`followup_answer`&&n.candidate?n.candidate.roundId:null;if(!r)return`proposals`;let i=kn(e,t).find(e=>e.roundId===r);return i?i.key:`proposals`}function vn(e,t){return(t||e.closedAt!==null&&e.closedAt!==void 0)&&e.phase===`awaiting_dispatch`&&e.dispatchedCount===0&&e.answeredCount===0}function yn(e){return e?e.reservedCount<e.callLimit?`remaining`:`exhausted`:`unknown`}function bn(e){switch(yn(e)){case`remaining`:return`全部席位已提交首轮独立提案，尚未进入交叉讨论或形成共识；原主持将按已批准范围与可用额度组织讨论，仅扩大范围或新增额度时需另行批准。`;case`exhausted`:return`全部席位已提交首轮独立提案，尚未进入交叉讨论或形成共识；当前已批准额度已用尽，如需继续进入交叉讨论请在原主持对话另行批准新增额度。`;default:return`全部席位已提交首轮独立提案，尚未进入交叉讨论或形成共识；原主持按已批准范围与可用额度组织讨论，扩大范围或新增额度需另行批准。`}}function xn(e){switch(yn(e)){case`remaining`:return`当前停在首轮收齐状态，不会由面板自动进入下一轮；原主持将按已批准范围与可用额度组织讨论，仅扩大范围或新增额度时需另行批准。`;case`exhausted`:return`当前停在首轮收齐状态；当前已批准额度已用尽，如需进入交叉讨论请在原主持对话另行批准新增额度。`;default:return`当前停在首轮收齐状态，不会由面板自动进入下一轮；原主持按已批准范围与可用额度组织讨论，扩大范围或新增额度需另行批准。`}}function Sn(e){switch(yn(e)){case`remaining`:return`已停在当前轮，不会自动开启下一轮；原主持可按已批准范围与可用额度继续组织，仅扩大范围或新增额度时需另行批准。`;case`exhausted`:return`已停在当前轮，不会自动开启下一轮；当前已批准额度已用尽，如需继续请在原主持对话另行批准新增额度。`;default:return`已停在当前轮，不会自动开启下一轮；原主持按已批准范围与可用额度组织后续讨论，扩大范围或新增额度需另行批准。`}}function Cn(e){return!e||e===`bound`?``:e===`expired`?`<section class="orca-callout is-warn is-compact-banner" role="alert">
      <div class="callout-title">${B(`alert`)}<span>原主持会话已过期</span></div>
      <p>会议记录已保留，但原终端主持关联已失效；请在原终端重新确认。</p>
    </section>`:`<section class="orca-callout is-warn is-compact-banner" role="alert">
    <div class="callout-title">${B(`alert`)}<span>原主持状态待核验</span></div>
    <p>暂时无法确认原终端主持状态，请在原终端核对，勿重复发起。</p>
  </section>`}function wn(e,t){if(t)return vn(e,!0)?`<section class="waiting-strip is-compact-banner" role="status">
        <div class="waiting-strip-title">${B(`lock`)}<span>已结束 · 未进行讨论</span></div>
        <p>该会议在零派发状态下关闭，未进行首轮提案或交叉讨论，未形成共识。</p>
      </section>`:e.phase===`stopped`?`<section class="waiting-strip is-compact-banner" role="status">
        <div class="waiting-strip-title">${B(`lock`)}<span>已结束 · 已停止</span></div>
        <p>该会议已停止并归档，已有发言保持只读保留，未形成共识。</p>
      </section>`:``;if(e.phase===`needs_attention`)return`<section class="orca-callout is-warn is-compact-banner" role="alert">
      <div class="callout-title">${B(`alert`)}<span>部分席位需要处理</span></div>
      <p>存在派发失败或回报状态不明的席位，系统未自动重发；请在原主持终端核对。</p>
    </section>`;if(e.phase===`proposals_complete`)return`<section class="waiting-strip is-complete is-compact-banner" role="status">
      <div class="waiting-strip-title">${B(`check`)}<span>首轮提案已收齐，待交叉讨论</span></div>
      <p>${bn(e.budget)}</p>
    </section>`;if(e.phase===`disagreement`||e.conclusion?.outcome===`disagreement`){let t=e.conclusion?.candidateRevision??e.discussion?.candidate.revision;return It(e.discussion?.roundNumber,e.configuration.maxDiscussionRounds)&&e.discussion&&e.configuration.maxDiscussionRounds?`<section class="orca-callout is-warn is-compact-banner" role="alert">
        <div class="callout-title">${B(`alert`)}<span>本轮存在分歧 · 已达轮数上限</span></div>
        <p>${t?`针对第 ${t} 版候选方案`:``}已达本场冻结的交叉讨论轮数上限（${e.discussion.roundNumber}/${e.configuration.maxDiscussionRounds} 轮），不可继续追加轮次，请按当前分歧收口。</p>
      </section>`:`<section class="orca-callout is-warn is-compact-banner" role="alert">
      <div class="callout-title">${B(`alert`)}<span>本轮存在分歧 · 未达成共识</span></div>
      <p>${t?`针对第 ${t} 版候选方案存在反对、弃权或未确认票；`:``}已停在当前轮，未获准继续前不会自动开启下一轮。</p>
    </section>`}return e.phase===`stopped`?`<section class="waiting-strip is-compact-banner" role="status">
      <div class="waiting-strip-title">${B(`lock`)}<span>会议已停止</span></div>
      <p>原主持已停止派发新任务，已有正式发言保持只读保留。</p>
    </section>`:``}function Tn(e,t,n,r,i){let a=t.get(e);if(!a)return{statementId:e,authorName:`历史分页中的原发言`,preview:`点击“定位原文”按需读取完整发言内容。`};let o=n.get(a.seatId),s=o?.agent??``,c=s?V(r,s):a.seatId;return{statementId:e,authorName:o?.displayName||c,preview:i[e]?.text||a.preview}}function En(e){if(e.isReadOnlyHistory||e.panel.phase===`stopped`)return!1;let t=e.meetingFollowupCapability;return t?t.enabled?!0:pn.has(t.reason):!1}function Dn(e){if(e.isReadOnlyHistory)return``;let t=e.meetingFollowupCapability;return!t||t.enabled||pn.has(t.reason)?``:`<div class="followup-capability-notice" role="status">
    ${B(`info`)}
    <span>定向追问暂不可用：${z(I(t.reason))}</span>
  </div>`}function On(e,t,n,r){let i=t.get(e.seatId),a=i?.agent??``,o=a?V(r.availableAgents,a):e.seatId,s=i?.displayName||o,c=r.statementTexts[e.statementId],l=c!==void 0&&(c.text.length>0||!c.loading&&!c.error),u=En(r),d=e.inputVersion===r.panel.inputVersion,f=u&&d,p=u&&!d?`较早版本发言（不可追问）`:null,m,h;if(e.kind===`discussion`)h=e.candidateRevision;else if(e.kind===`followup_answer`){h=e.candidate?.candidateRevision;let i=r.followupDetails?.[e.requestId];m=Qt(i?.detail?.question??i?.question??(i?.loading?`正在读取追问正文…`:void 0),Tn(e.referenceStatementId,n,t,r.availableAgents,r.statementTexts))}return{statementId:e.statementId,seatId:e.seatId,agentId:a,agentLabel:o,authorName:s,role:i?.role??``,kind:e.kind,stance:e.kind===`discussion`?e.stance:void 0,candidateRevision:h,highlighted:r.highlightedStatementId===e.statementId,targetedForFollowup:!!r.composerOpen&&r.activeComposerSourceId===e.statementId,canAskFollowup:f,followupDisabledNote:p,followupContextHtml:m,preview:e.preview,loadedText:l?c.text:null,suggestion:c?.suggestion,nextOffset:c?c.nextOffset:null,expanded:!!r.expandedStatements[e.statementId],loadingFullText:!!c?.loading,textLoadError:c?.error?c.error.message:null}}function kn(e,t){let n=t.filter(e=>e.kind===`discussion`),r=e.configuration.maxDiscussionRounds,i=[],a=new Map;for(let t of n){let n=a.get(t.roundId);if(n===void 0){n=i.length,a.set(t.roundId,n);let o=e.discussion&&e.discussion.roundId===t.roundId?e.discussion.roundNumber:n+1;i.push({key:gn(o),roundId:t.roundId,roundNumber:o,shortLabel:`R${o}`,fullLabel:Ft(o,t.candidateRevision,r),candidateRevision:t.candidateRevision,items:[]})}i[n].items.push(t)}if(e.discussion&&!a.has(e.discussion.roundId)){let t=e.discussion;i.push({key:gn(t.roundNumber),roundId:t.roundId,roundNumber:t.roundNumber,shortLabel:`R${t.roundNumber}`,fullLabel:Ft(t.roundNumber,t.candidate.revision,r),candidateRevision:t.candidate.revision,items:[]})}return i}function An(e,t,n,r){if(n===`conclusion`)return`conclusion`;let i=kn(e,t);if(r){if(r===`proposals`)return`proposals`;if(i.some(e=>e.key===r))return r}return i.length>0?i[i.length-1].key:`proposals`}function jn(e,t,n){if(n===`proposals`)return t.filter(e=>e.kind===`proposal`).map(e=>e.statementId);if(n.startsWith(`round:`)){let r=kn(e,t).find(e=>e.key===n);return r?r.items.map(e=>e.statementId):[]}return t.map(e=>e.statementId)}function Mn(e,t,n,r){let i=[],a=t.length>0||e.phase===`proposals_complete`||e.phase===`consensus`?`done`:e.phase===`proposals_running`?`working`:e.phase===`needs_attention`?`warn`:`pending`;i.push({key:`proposals`,shortLabel:`首轮`,fullLabel:`首轮独立提案`,status:a,active:n===`proposals`});for(let r of t){let t=e.discussion?.roundId===r.roundId,a=`done`;t?a=e.phase===`discussion_running`?`working`:e.phase===`consensus`&&e.conclusion?.outcome===`consensus`?`done`:e.phase===`disagreement`||e.phase===`needs_attention`?`warn`:`pending`:r.items.some(e=>e.stance!==`endorse`)&&(a=`warn`),i.push({key:r.key,shortLabel:r.shortLabel,fullLabel:r.fullLabel,status:a,active:n===r.key})}let o=r||e.phase===`consensus`||e.phase===`disagreement`?`结论`:`候选与结论`,s=e.phase===`consensus`&&e.conclusion?.outcome===`consensus`?`done`:e.phase===`disagreement`||e.phase===`needs_attention`?`warn`:`pending`;return i.push({key:`conclusion`,shortLabel:o,fullLabel:o,status:s,active:n===`conclusion`}),i}function Nn(e,t,n,r){let{panel:i,statements:a,availableAgents:o,statementTexts:s}=e,c=i.configuration.seats;if(c.length===0||vn(i,r))return``;let l=new Map(i.seatProgress.map(e=>[e.seatId,e.status])),u=new Map(a.filter(e=>e.kind===`proposal`).map(e=>[e.seatId,e])),d=c.map(e=>{let t=V(o,e.agent),n=We(e.role);return{seatId:e.seatId,agentId:e.agent,agentLabel:t,displayName:e.displayName||t,roleLabel:n.badgeLabel}}),f=n===`conclusion`?t.length>0?t[t.length-1].key:`proposals`:n,p=t.find(e=>e.key===f),m=!!(p&&i.discussion&&i.discussion.roundId===p.roundId),h=!i.discussion,g=d.map(t=>{if(!p){let n=u.get(t.seatId);if(n)return{seat:t,stateKey:`submitted`,stateLabel:`已提交`,statementId:n.statementId};if(h){let n=on(l.get(t.seatId));return n.key===`submitted`&&e.statementsNextCursor!==null?{seat:t,stateKey:`submitted`,stateLabel:`已提交`}:{seat:t,stateKey:n.key,stateLabel:n.label}}return{seat:t,stateKey:e.statementsNextCursor===null?`empty`:`pending`,stateLabel:e.statementsNextCursor===null?`无记录`:`待加载`}}let n=p.items.find(e=>e.seatId===t.seatId);if(n){let e=sn(n.stance);return{seat:t,stateKey:e.key,stateLabel:e.label,statementId:n.statementId}}if(m){let e=l.get(t.seatId);if(e===`answered`)return{seat:t,stateKey:`pending`,stateLabel:`待加载`};let n=on(e);return{seat:t,stateKey:n.key,stateLabel:n.label}}return{seat:t,stateKey:`pending`,stateLabel:e.statementsNextCursor===null?`未表态`:`待加载`}}),_,v;if(p){let e=g.filter(e=>e.stateKey===`endorse`).length,t=g.filter(e=>e.stateKey===`object`).length;_=`${e}/${c.length}`,v=m&&i.phase===`consensus`&&i.conclusion?.outcome===`consensus`?`全员共识`:m&&i.phase===`discussion_running`?`表态进行中`:m&&i.phase===`needs_attention`?`部分待处理`:t>0?`${t} 票反对`:e===c.length&&m?`待服务收口`:`存在分歧`}else{let e=h?i.answeredCount:g.filter(e=>e.stateKey===`submitted`).length;_=`${e}/${c.length}`,v=i.phase===`needs_attention`&&h?`部分待处理`:i.phase===`proposals_running`&&h?`盲提进行中`:i.phase===`awaiting_dispatch`&&h?`等待派发`:e===c.length?`首轮已收齐`:`首轮提案`}let y=[{key:`proposals`,shortLabel:`首轮`},...t.map(e=>({key:e.key,shortLabel:e.shortLabel,bucket:e}))],b=y.map(()=>({endorse:0,object:0,abstain:0,submitted:0,waiting:0,attention:0,pending:0,empty:0})),x=d.map(t=>{let n=null;return{seat:t,cells:y.map((r,a)=>{if(!r.bucket){let n=u.get(t.seatId),i,o,c,d;if(n){i=`submitted`,o=`已提交`,c=n.statementId;let e=s[n.statementId],r=tt(e?.text||n.preview);d=`${t.displayName} · 首轮已提交：${r.headline}`}else if(h){let e=on(l.get(t.seatId));i=e.key,o=e.label,d=`${t.displayName} · 首轮 ${e.label}`}else i=`pending`,o=e.statementsNextCursor===null?`无记录`:`待加载`,d=`${t.displayName} · 首轮 ${o}`;return b[a][i]+=1,{roundKey:r.key,roundLabel:r.shortLabel,stateKey:i,stateLabel:o,statementId:c,inspectText:d}}let o=r.bucket.items.find(e=>e.seatId===t.seatId),c=!!(i.discussion&&i.discussion.roundId===r.bucket.roundId),d,f,p,m;if(o){let e=sn(o.stance);d=e.key,f=e.label,p=o.statementId;let n=s[o.statementId],i=tt(n?.text||o.preview);m=`${t.displayName} · ${r.shortLabel} ${e.label}：${i.headline}`}else if(c){let e=l.get(t.seatId);if(e===`answered`)d=`pending`,f=`待加载`;else{let t=on(e);d=t.key,f=t.label}m=`${t.displayName} · ${r.shortLabel} ${f}`}else d=`pending`,f=e.statementsNextCursor===null?`未表态`:`待加载`,m=`${t.displayName} · ${r.shortLabel} ${f}`;let g=n!==null&&n!==d&&(d===`endorse`||d===`object`);return(d===`endorse`||d===`object`||d===`abstain`)&&(n=d),b[a][d]+=1,{roundKey:r.key,roundLabel:r.shortLabel,stateKey:d,stateLabel:f,statementId:p,inspectText:m,flipped:g}})}}),S=y.map((e,t)=>({roundKey:e.key,shortLabel:e.shortLabel,isActive:e.key===f,counts:b[t]})),C=i.phase===`consensus`&&i.conclusion?.outcome===`consensus`?`<strong>${c.length}/${c.length} 全员共识</strong> · 点击色块直达对应轮次全文`:i.phase===`disagreement`?`<strong>存在分歧</strong> · 悬停色块预览观点，点击进入全文`:i.phase===`proposals_running`||i.phase===`discussion_running`?`<strong>讨论进行中</strong> · 悬停色块预览已提交观点`:`点击任意色块直接进入该轮全文阅读`;return fn({mode:e.visualMode??`bus`,bus:{roundKey:f,roundLabel:p?p.shortLabel:`首轮`,coreRatioText:_,coreSubLabel:v,seats:g,selectedSeatId:e.seatFilterId??null,chargeEpoch:e.chargeEpoch??0},matrix:{columns:S,rows:x,selectedSeatId:e.seatFilterId??null,defaultInspectHtml:C,hasUnloadedStatements:e.statementsNextCursor!==null}})}function Pn(e,t){let{panel:n,statements:r,statementTexts:i,availableAgents:a}=e,o=r.filter(e=>e.kind===`discussion`),s=new Map(r.filter(e=>e.kind===`proposal`).map(e=>[e.statementId,e])),c=[];if(n.discussion){let e=n.discussion.candidate,r=e.sourceStatementIds.map((e,n)=>{let r=s.get(e),i=r?t.get(r.seatId):void 0;return{statementId:e,label:i?.displayName?`${i.displayName} · 首轮提案`:`首轮提案 #${n+1}`}}),l=new Map;for(let t of o)t.candidateId===e.candidateId&&t.candidateRevision===e.revision&&l.set(t.seatId,t);let u=n.configuration.seats.map(e=>{let t=V(a,e.agent),r=e.displayName||t,o=l.get(e.seatId);if(!o)return{seatId:e.seatId,agentId:e.agent,agentLabel:t,seatName:r,stance:`missing`,stanceLabel:n.seatProgress.some(t=>t.seatId===e.seatId&&t.status===`answered`)?`表态尚未加载`:`未表态`};let s=lt(o.stance),c=i[o.statementId];return{seatId:e.seatId,agentId:e.agent,agentLabel:t,seatName:r,stance:hn(o.stance),stanceLabel:s.label,reason:c?.text||o.preview,suggestion:c?.suggestion,sourceStatementId:o.statementId}});c.push({candidateId:e.candidateId,title:`候选方案`,revisionNumber:e.revision,summary:e.text,isCurrent:!0,isSuperseded:!1,sources:r,positions:u})}let l=n.discussion?`${n.discussion.candidate.candidateId}#${n.discussion.candidate.revision}`:null,u=new Map;for(let e of o){let t=`${e.candidateId}#${e.candidateRevision}`;if(t===l)continue;let n=u.get(t);n||(n={candidateId:e.candidateId,revision:e.candidateRevision,items:[]},u.set(t,n)),n.items.push(e)}let d=[...u.values()].sort((e,t)=>t.revision-e.revision);for(let e of d){let n=e.items.map(e=>{let n=t.get(e.seatId),r=n?.agent??``,o=r?V(a,r):e.seatId,s=lt(e.stance),c=i[e.statementId];return{seatId:e.seatId,agentId:r,agentLabel:o,seatName:n?.displayName||o,stance:hn(e.stance),stanceLabel:s.label,reason:c?.text||e.preview,suggestion:c?.suggestion,sourceStatementId:e.statementId}});c.push({candidateId:e.candidateId,title:`候选方案`,revisionNumber:e.revision,summary:`早先讨论版本（已有更新修订）。`,isCurrent:!1,isSuperseded:!0,positions:n})}return c}function Fn(e,t){let{panel:n,statements:r,statementTexts:i,meetingHistory:a,availableAgents:o}=e,s=n.discussion,c=n.conclusion,l=a?.hostSummary,u=new Map(r.map(e=>[e.statementId,e])),d=c?c.statementIds.map(e=>u.get(e)).filter(e=>!!(e&&e.kind===`discussion`)):s?r.filter(e=>e.kind===`discussion`&&e.candidateId===s.candidate.candidateId&&e.candidateRevision===s.candidate.revision):[],f=e=>{let n=t.get(e);return n?n.displayName||V(o,n.agent):e},p=[],m=[],h=[];for(let e of d){let n=t.get(e.seatId)?.agent??``,r=n?V(o,n):e.seatId,a=f(e.seatId),s=i[e.statementId],c=s?.text||e.preview;if(e.stance===`endorse`)h.push({seatId:e.seatId,agentId:n,agentLabel:r,seatName:a}),s?.suggestion&&m.push({text:`${a}：${s.suggestion}`,sourceStatementId:e.statementId,sourceLabel:`查看来源`});else{let t=e.stance===`object`?`反对`:`弃权`;p.push({text:`${a}（${t}）：${c}`,sourceStatementId:e.statementId,sourceLabel:`定位原文`}),s?.suggestion&&m.push({text:`${a} 建议：${s.suggestion}`,sourceStatementId:e.statementId,sourceLabel:`查看来源`})}}let g=!!e.isReadOnlyHistory;if(n.phase===`consensus`&&c?.outcome===`consensus`)return{outcome:`consensus`,bannerTitle:g?`已结束 · 已达成全员共识`:`已达成全员共识`,bannerDetail:g?`该会议已获全体在场席位（${n.configuration.seats.length}/${n.configuration.seats.length}）一致认可并关闭归档。`:`服务已确认全部在场席位（${n.configuration.seats.length}/${n.configuration.seats.length}）明确认可当前候选方案。`,finalCandidateTitle:`候选方案`,finalCandidateRevision:c.candidateRevision,finalCandidateSummary:s?.candidate.text,endorsingSeats:h,unresolvedDisagreements:[],actionItems:m,hostSummary:l,roundStopNote:g?void 0:`本轮已收口；如需归档结束或另起议题，请在原主持对话确认。`};if(n.phase===`disagreement`||c?.outcome===`disagreement`){let e=c?.candidateRevision??s?.candidate.revision,t=It(s?.roundNumber,n.configuration.maxDiscussionRounds)&&s&&n.configuration.maxDiscussionRounds?`已达本场冻结的交叉讨论轮数上限（${s.roundNumber}/${n.configuration.maxDiscussionRounds} 轮），不可通过追加预算继续开轮，请按当前分歧收口或由原主持关闭归档。`:Sn(n.budget);return{outcome:`diverged`,bannerTitle:g?`已结束 · 存在分歧`:`存在分歧 · 未达成共识`,bannerDetail:g?`该会议未达成全员一致认可并已关闭归档，以下保留最终焦点方案、各方表态依据与原主持总结。`:`本轮未获得全体在场成员一致认可，已按分歧收口并保留各方依据。`,finalCandidateTitle:s||c?`候选方案`:void 0,finalCandidateRevision:e,finalCandidateSummary:s?.candidate.text,endorsingSeats:h.length>0?h:void 0,unresolvedDisagreements:p,actionItems:m,hostSummary:l,roundStopNote:g?void 0:t}}if(vn(n,g))return{outcome:`stopped`,bannerTitle:`已结束 · 未进行讨论`,bannerDetail:`该会议在零派发状态下关闭，未进行首轮提案或交叉讨论，未形成共识。`,unresolvedDisagreements:[],actionItems:[],hostSummary:l};if(n.phase===`proposals_complete`)return{outcome:g?`stopped`:`paused_at_round`,bannerTitle:g?`已结束 · 仅完成首轮提案`:`首轮提案已收齐，待交叉讨论`,bannerDetail:g?`该会议在首轮独立提案收齐后关闭，未进入交叉讨论，未形成共识。`:`首轮独立提案仅用于收集各方方案，不代表已达成共识或会议结束。`,unresolvedDisagreements:[],actionItems:[],hostSummary:l,roundStopNote:g?void 0:xn(n.budget)};if(n.phase===`discussion_running`){let e=s?.roundNumber??1;return g?{outcome:`stopped`,bannerTitle:`已结束 · 未收口`,bannerDetail:`该会议在交叉讨论第 ${e} 轮未完成收口时关闭，未形成共识。`,finalCandidateTitle:s||c?`候选方案`:void 0,finalCandidateRevision:s?.candidate.revision,finalCandidateSummary:s?.candidate.text,endorsingSeats:h.length>0?h:void 0,unresolvedDisagreements:p,actionItems:m,hostSummary:l}:{outcome:`in_progress`,bannerTitle:`交叉讨论第 ${e} 轮进行中`,bannerDetail:`本轮已收到 ${n.answeredCount}/${n.configuration.seats.length} 席位表态，尚待服务收口判定。`,finalCandidateTitle:s||c?`候选方案`:void 0,finalCandidateRevision:s?.candidate.revision,finalCandidateSummary:s?.candidate.text,endorsingSeats:h.length>0?h:void 0,unresolvedDisagreements:p,actionItems:m,hostSummary:l}}return n.phase===`needs_attention`?{outcome:`needs_attention`,bannerTitle:g?`已结束 · 未收口`:`部分席位待核对`,bannerDetail:g?`该会议存在未完成或异常席位并已关闭归档，未形成共识。`:`当前存在派发失败或结果不明的席位，暂无法形成有效结论。`,finalCandidateTitle:s||c?`候选方案`:void 0,finalCandidateRevision:s?.candidate.revision,finalCandidateSummary:s?.candidate.text,unresolvedDisagreements:p,actionItems:m,hostSummary:l}:n.phase===`stopped`?{outcome:`stopped`,bannerTitle:g?`已结束 · 已停止`:`会议已停止`,bannerDetail:g?`该会议已停止并关闭归档，已有发言保持只读保留，未形成共识。`:`原主持已停止本次会议，不再派发新任务；已有发言保持只读保留。`,finalCandidateTitle:s||c?`候选方案`:void 0,finalCandidateRevision:s?.candidate.revision,finalCandidateSummary:s?.candidate.text,unresolvedDisagreements:p,actionItems:m,hostSummary:l}:{outcome:g?`stopped`:`in_progress`,bannerTitle:g?`已结束 · 未收口`:n.phase===`awaiting_dispatch`?`会议已创建，成员尚未派发`:`首轮独立提案进行中`,bannerDetail:g?`该会议在首轮阶段关闭（已提交 ${n.answeredCount}/${n.configuration.seats.length}），未形成共识。`:`当前已提交首轮提案 ${n.answeredCount}/${n.configuration.seats.length}，尚未进入交叉讨论或形成结论。`,unresolvedDisagreements:[],actionItems:[],hostSummary:l}}function In(e,t){let n=e.locatedStatement;if(!n||e.statements.some(e=>e.statementId===n))return``;let r=e.statementTexts[n];if(r?.error&&!r.text)return`<section class="located-statement-box is-error" tabindex="-1" role="alert" aria-label="引用原文读取失败">
      <div class="located-statement-head">
        <span>无法读取所引用的原文</span>
        <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="dismiss-located-statement">关闭</button>
      </div>
      <p class="located-statement-err">${z(r.error.message)}</p>
      <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-statement-more" data-statement-id="${z(n)}">重试</button>
    </section>`;if(!r?.statement)return`<section class="located-statement-box" tabindex="-1" role="status" aria-label="已定位的引用原文">
      <div class="located-statement-head">
        <span>正在读取分页外引用原文…</span>
        <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="dismiss-located-statement">关闭</button>
      </div>
    </section>`;let i=On({...r.statement,preview:r.text},t,new Map(e.statements.map(e=>[e.statementId,e])),e);return`<section class="located-statement-box" tabindex="-1" aria-label="已定位的引用原文">
    <div class="located-statement-head">
      <span>已定位到分页外原文 · ${z(i.authorName)}</span>
      <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="dismiss-located-statement">关闭</button>
    </div>
    <div class="digest-list">${gt(i)}</div>
  </section>`}function Ln(e,t,n){let r=e.followups??[],i=r.filter(e=>e.phase!==`answered`&&e.phase!==`cancelled`);if(e.followupsStatus===`error`&&r.length===0&&e.followupsError&&e.followupsError.code!==`transport_error`)return`<div class="timeline-round-group" data-round-group="followups-queue">
      <div class="section-divider">定向追问状态</div>
      <div class="proposal-inline-error" role="alert">
        <span>${z(e.followupsError.message)}</span>
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-followups">重试</button>
      </div>
    </div>`;if(i.length===0&&!e.followupsNextCursor)return``;let a=i.map(r=>{let i=t.get(r.targetSeatId),a=i?.agent??``,o=a?V(e.availableAgents,a):r.targetSeatId,s=i?.displayName||o,c=Bt(r.phase,r.reminder,r.reason),l=e.followupDetails?.[r.requestId],u=l?.detail?.question??l?.question??(l?.error?`无法读取追问正文：${l.error.message}`:`正在读取追问正文…`),d=Tn(r.referenceStatementId,n,t,e.availableAgents,e.statementTexts);return en({followupId:r.requestId,targetSeatName:s,targetAgentId:a,targetAgentLabel:o,statusKind:r.phase,statusLabel:c.label,statusDetail:c.detail,question:u,quoteRef:d,answerStatementId:r.answerStatementId??null,reminderWarning:c.reminderWarning})}).join(``),o=e.followupsNextCursor!==null&&e.followupsNextCursor!==void 0?`<div class="timeline-more-row">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-more-followups" ${e.followupsLoadingMore?`disabled`:``}>
            ${B(`refresh`)}<span>${e.followupsLoadingMore?`加载中…`:`加载更多追问`}</span>
          </button>
        </div>`:``;return`<div class="timeline-round-group" data-round-group="followups-queue">
    <div class="section-divider">${e.isReadOnlyHistory?`未完成追问记录（${i.length}）`:`定向追问进行中（${i.length}）`}</div>
    <div class="proposal-list">${a}</div>
    ${o}
  </div>`}function Rn(e,t,n){let r=e.find(e=>e.isCurrent);if(!r)return``;let i=r.sources&&r.sources.length>0?`<div class="candidate-sources">
          <span class="candidate-sources-label">基于：</span>
          ${r.sources.map(e=>`<button type="button" class="source-jump-link" data-action="locate-statement" data-statement-id="${z(e.statementId)}">${z(e.label)}</button>`).join(``)}
        </div>`:``;return`<section class="candidate-focus ${n?`is-expanded`:``}" aria-label="本轮候选方案">
    <div class="candidate-focus-head">
      <div class="candidate-title-group">
        <strong>第 ${t} 轮候选</strong>
        <span class="candidate-rev-badge">第 ${r.revisionNumber} 版</span>
      </div>
      <div class="candidate-focus-actions">
        <button type="button" class="text-link-btn" data-action="toggle-candidate-expanded" aria-expanded="${String(n)}">${n?`收起`:`展开全文`}</button>
        <button type="button" class="text-link-btn" data-action="select-round-step" data-round-key="conclusion">看结论</button>
      </div>
    </div>
    <p class="candidate-focus-text">${z(r.summary)}</p>
    ${i}
  </section>`}function zn(e,t,n,r,i){let{panel:a,statementsStatus:o,statements:s,statementsError:c,statementsNextCursor:l,statementsLoadingMore:u}=e,d=new Map(s.map(e=>[e.statementId,e])),f=Dn(e),p=In(e,t),m=Ln(e,t,d);if(o===`loading`&&s.length===0)return`<section class="proposals-section" aria-label="讨论记录">
      ${f}
      ${p}
      ${m}
      <div class="empty-timeline-card" role="status">
        <div class="empty-timeline-title">${B(`refra`)}<span>正在读取发言记录…</span></div>
      </div>
    </section>`;if(o===`error`&&s.length===0){let e=a.discussion?`无法读取讨论记录`:`无法读取提案记录`;return`<section class="proposals-section" aria-label="讨论记录">
      ${f}
      ${p}
      ${m}
      <div class="orca-callout is-error" role="alert">
        <div class="callout-title">${B(`alert`)}<span>${e}</span></div>
        <p>${z(c?.message??`读取会议发言失败。`)}</p>
        <div class="callout-actions">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-statements">
            ${B(`refresh`)}<span>重试</span>
          </button>
        </div>
      </div>
    </section>`}let h=n.find(e=>e.key===r),g=!h,_=g?s.filter(e=>e.kind===`proposal`):h.items,v=s.filter(e=>e.kind===`followup_answer`);if(s.length===0&&_.length===0){let t=!!e.isReadOnlyHistory,n=`暂无发言记录`,r=`当前未读取到正式发言。`;return vn(a,t)?(n=`未进行讨论（零派发关闭）`,r=`该历史会议关闭前未派发任何成员席位，无正式发言记录。`):t?(n=`暂无已入库发言`,r=`该历史会议未记录任何正式发言。`):a.phase===`awaiting_dispatch`?(n=`会议已创建，成员尚未派发`,r=`当前尚未派发成员任务，暂无讨论发言。`):a.phase===`proposals_running`?(n=`首轮提案进行中`,r=`已派发成员正在独立准备提案，正式发言入库后会在此显示。`):a.phase===`discussion_running`?(n=`交叉讨论第 ${a.discussion?.roundNumber??1} 轮进行中`,r=`正在等待成员提交本轮交叉表态。`):a.phase===`needs_attention`?(n=`暂无已入库发言`,r=`部分席位派发或回报异常，请先在原主持终端核对。`):a.phase===`stopped`&&(n=`暂无已入库发言`,r=`会议已停止，未记录任何正式发言。`),`<section class="proposals-section" aria-label="讨论记录">
      ${f}
      ${p}
      ${m}
      <div class="empty-timeline-card" role="status">
        <div class="empty-timeline-title">${B(`refra`)}<span>${z(n)}</span></div>
        <p>${z(r)}</p>
      </div>
    </section>`}let y=e.stanceFilter??`all`,b=e.seatFilterId??null,x=_;b?x=x.filter(e=>e.seatId===b):!g&&y!==`all`&&(x=x.filter(e=>e.kind===`discussion`?y===`diverged`?e.stance!==`endorse`:e.stance===`endorse`:!0));let S=g&&!a.discussion&&!e.isReadOnlyHistory,C=!!(h&&a.discussion&&a.discussion.roundId===h.roundId&&!e.isReadOnlyHistory),w=new Set(_.map(e=>e.seatId)),T=(S||C)&&y===`all`?i.filter(e=>!w.has(e.seatId)&&(!b||b===e.seatId)&&e.statusKind!==`submitted`).map(ht).join(``):``,E=g?`首轮独立提案`:h.fullLabel,D=!g&&!b&&_.length>0?`<div class="stance-filter-bar" role="group" aria-label="按立场筛选">
          <button type="button" class="chip-filter" data-action="set-stance-filter" data-stance-filter="all" aria-pressed="${String(y===`all`)}">全部</button>
          <button type="button" class="chip-filter" data-action="set-stance-filter" data-stance-filter="diverged" aria-pressed="${String(y===`diverged`)}">仅分歧</button>
          <button type="button" class="chip-filter" data-action="set-stance-filter" data-stance-filter="endorse" aria-pressed="${String(y===`endorse`)}">仅认可</button>
        </div>`:``,ee=x.map(n=>gt(On(n,t,d,e))).join(``)+T,te=h&&_.length===0&&!b&&ee.length>0?`<p class="waiting-round-hint" role="status">本轮交叉讨论尚未收到成员表态（${a.answeredCount}/${a.configuration.seats.length}）。</p>`:``,ne=ee.length>0?`${te}<div class="digest-list">${ee}</div>`:`<div class="empty-timeline-card" role="status">
          <p>${h&&_.length===0?`本轮交叉讨论尚未收到成员表态（${a.answeredCount}/${a.configuration.seats.length}）。`:`当前筛选条件下无发言记录。`}</p>
        </div>`,re=v.length>0?`<div class="timeline-round-group" data-round-group="followup-answers">
          <div class="section-divider">定向追问回答（${v.length}）</div>
          <div class="digest-list">${v.map(n=>gt(On(n,t,d,e))).join(``)}</div>
        </div>`:``,O=c&&s.length>0?`<div class="proposal-inline-error" role="alert">
          <span>${z(c.message)}</span>
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-more-statements">重试</button>
        </div>`:``,ie=l===null?``:`<div class="timeline-more-row">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-more-statements" ${u?`disabled`:``}>
            ${B(`refresh`)}<span>${u?`加载中…`:`加载更多发言`}</span>
          </button>
        </div>`;return`<section class="proposals-section" aria-label="讨论记录">
    ${f}
    ${p}
    <div class="timeline-round-group" data-round-group="${z(r)}">
      <div class="list-header">
        <span>${z(E)}（${x.length}）</span>
        ${D}
      </div>
      ${ne}
    </div>
    ${re}
    ${m}
    ${O}
    ${ie}
  </section>`}function Bn(e,t,n){let r=e.readerStatementId;if(!r)return null;let i=new Map(e.statements.map(e=>[e.statementId,e])),a=i.get(r),o=e.statementTexts[r],s=a||(o?.statement?{...o.statement,preview:o.text}:null);if(!s)return o?.loading?`<section class="statement-reader" aria-label="正在读取发言" tabindex="-1">
        <div class="reader-topbar">
          <button type="button" class="reader-back-btn" data-action="close-reader">
            ${B(`chevron-left`)}<span>返回列表</span>
          </button>
        </div>
        <div class="reader-body"><p class="proposal-loading" role="status">正在读取完整发言…</p></div>
      </section>`:o?.error?`<section class="statement-reader" aria-label="读取发言失败" tabindex="-1">
        <div class="reader-topbar">
          <button type="button" class="reader-back-btn" data-action="close-reader">
            ${B(`chevron-left`)}<span>返回列表</span>
          </button>
        </div>
        <div class="reader-body">
          <div class="proposal-inline-error" role="alert">
            <span>${z(o.error.message)}</span>
            <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-statement-more" data-statement-id="${z(r)}">重试</button>
          </div>
        </div>
      </section>`:null;let c=On(s,t,i,e),l=_n(e.panel,e.statements,s),u=n.find(e=>e.key===l),d=s.kind===`followup_answer`?`定向回答`:u?u.fullLabel:`首轮独立提案`,f=s.kind===`followup_answer`?e.statements.filter(e=>e.kind===`followup_answer`).map(e=>e.statementId):jn(e.panel,e.statements,l),p=Math.max(0,f.indexOf(r)),m=f.includes(r)?f.length:1;return it({statementId:c.statementId,seatId:c.seatId,agentId:c.agentId,agentLabel:c.agentLabel,authorName:c.authorName,role:c.role,kind:c.kind,stance:c.stance,candidateRevision:c.candidateRevision,roundLabel:d,preview:c.preview,loadedText:c.loadedText,suggestion:c.suggestion,nextOffset:c.nextOffset,loadingFullText:c.loadingFullText,textLoadError:c.textLoadError,followupContextHtml:c.followupContextHtml,canAskFollowup:!!c.canAskFollowup,targetedForFollowup:!!c.targetedForFollowup,highlighted:!!c.highlighted,followupDisabledNote:c.followupDisabledNote??null,pagerIndex:p,pagerTotal:m,prevStatementId:p>0?f[p-1]??null:null,nextStatementId:p>=0&&p<f.length-1?f[p+1]??null:null})}function Vn(e,t){return t?`历史记录仅供只读回看；不会重新激活会议，也不会覆盖当前准备配置。`:e.seatProgress.some(e=>e.status===`reserved`||e.status===`dispatched`)?`当前有席位在途，不可直接空会议关闭；如需停止新派发请在原主持对话确认。`:e.phase===`awaiting_dispatch`&&e.dispatchedCount===0?`当前无在途席位；如需结束空会议，请在原主持对话确认，历史记录会保留。`:It(e.discussion?.roundNumber,e.configuration.maxDiscussionRounds)?`已达本场交叉讨论轮数上限，不可继续追加轮次；如需结束归档请在原主持对话确认，历史记录会保留。`:`如需停止、结束归档，或扩大范围/新增额度，请在原主持对话确认，历史记录会保留。`}function Hn(e){let{panel:t,availableAgents:n,activeTab:r}=e,i=!!e.isReadOnlyHistory,a=t.configuration.seats,o=new Map(a.map(e=>[e.seatId,e])),s=new Map(t.seatProgress.map(e=>[e.seatId,e.status])),c=i?[]:(e.followups??[]).filter(Vt),l=new Set(c.filter(e=>e.phase===`dispatched`||e.phase===`reserved`).map(e=>e.targetSeatId)),u=new Set(c.filter(e=>e.phase===`queued`).map(e=>e.targetSeatId)),d=a.map(e=>{let t=V(n,e.agent),r=ct(s.get(e.seatId)),i=r.kind,a=r.text;return l.has(e.seatId)&&r.kind!==`attention`?(i=`waiting`,a=`追问处理中`):u.has(e.seatId)&&r.kind===`submitted`&&(i=`waiting`,a=`追问排队中`),{seatId:e.seatId,agentId:e.agent,agentLabel:t,displayName:e.displayName||t,role:e.role,statusKind:i,statusText:a}}),f=kn(t,e.statements),p=i?``:Cn(t.binding),m=r===`discussion`?Bn(e,o,f):null;if(m)return`${p}${m}`;let h=An(t,e.statements,r,e.selectedRoundKey),g=Mn(t,f,h,i),_=e.composerOpen?`<section class="member-compact-wrap" aria-label="成员状态">${mt(d)}</section>`:Nn(e,f,h,i),v=Pn(e,o),y=t.configuration.constraints?`<details class="constraints-details" data-fold-id="meeting-constraints">
        <summary><span class="disclosure-summary-left">${B(`chevron`,`disclosure-chevron`)}<span>查看补充约束</span></span></summary>
        <pre class="constraints-pre">${z(t.configuration.constraints)}</pre>
      </details>`:``,b=t.discussion!==void 0&&(t.phase===`discussion_running`||t.phase===`consensus`||t.phase===`disagreement`||t.phase===`needs_attention`||t.phase===`stopped`),x=t.configuration.maxDiscussionRounds,S=[b&&t.discussion?Pt(t.discussion.roundNumber,x):`首轮提案`,`已提交 ${t.answeredCount}/${a.length}`];if(!b&&typeof x==`number`&&Number.isSafeInteger(x)&&x>=1&&S.push(`上限 ${x} 轮`),(t.dispatchedCount>0||t.phase===`awaiting_dispatch`)&&S.push(`已派发 ${t.dispatchedCount}`),c.length>0&&S.push(`${c.length} 条追问待答`),b&&t.discussion){let e=Lt(t.discussion);S.push(`本轮预算 ${t.discussion.reservedCount}/${e}`),t.budget&&S.push(`累计预算 ${t.budget.reservedCount}/${t.budget.callLimit}`)}else t.budget&&S.push(`预算 ${t.budget.reservedCount}/${t.budget.callLimit}`);let C=t.conclusion?.statementIds.some(t=>!e.statements.some(e=>e.statementId===t))?`<div class="proposal-inline-error" role="status">
        <span>${z(e.statementsError?.message??`部分表态依据尚未加载；这不表示成员缺票。`)}</span>
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="${e.statementsNextCursor===null?`reload-statements`:`load-more-statements`}" ${e.statementsLoadingMore||e.statementsStatus===`loading`?`disabled`:``}>
          ${e.statementsLoadingMore?`加载中…`:`加载更多表态依据`}
        </button>
      </div>`:``,w=!!(h!==`conclusion`&&h!==`proposals`&&t.discussion&&gn(t.discussion.roundNumber)===h),T=h===`conclusion`?`<div id="meeting-tabpanel" role="tabpanel" aria-labelledby="tab-conclusion">
          ${Et(Fn(e,o))}
          ${C}
          ${xt(v)}
        </div>`:`<div id="meeting-tabpanel" role="tabpanel" aria-labelledby="tab-discussion">
          ${w&&t.discussion?`<div class="candidate-focus-wrap">${Rn(v,t.discussion.roundNumber,!!e.candidateExpanded)}</div>`:``}
          ${zn(e,o,f,h,d)}
        </div>`,E=h===`conclusion`?``:wn(t,i);return`${p}
  <section class="meeting-head meeting-head-compact" aria-label="${i?`历史会议`:`当前会议`}">
    <h2 class="meeting-topic" title="${z(t.topic)}">${z(t.topic)}</h2>
    <div class="meeting-meta-line">${z(S.join(` · `))}</div>
    ${y}
    ${pt(g)}
  </section>
  ${E}
  ${_}
  ${T}
  <p class="meeting-close-note">${z(Vn(t,i))}</p>`}var Un={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function H(e){return e.replace(/[&<>"']/g,e=>Un[e]??e)}function U(e,t=``){return`<svg class="icon ${t}" aria-hidden="true"><use href="#i-${e}"/></svg>`}function Wn(e){if(e===null||!Number.isFinite(e))return``;let t=new Date(e);return Number.isNaN(t.getTime())?``:`${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,`0`)}-${String(t.getDate()).padStart(2,`0`)} ${String(t.getHours()).padStart(2,`0`)}:${String(t.getMinutes()).padStart(2,`0`)}`}function Gn(e){return e===`consensus`?{badgeClass:`is-ok`,label:`已达成共识`}:e===`disagreement`?{badgeClass:`is-warn`,label:`存在分歧`}:{badgeClass:`is-muted`,label:`未形成结论`}}function Kn(e){return e.closedAt!==null&&e.phase===`awaiting_dispatch`&&e.dispatchedCount===0&&e.answeredCount===0}function qn(e){return e.phase===`consensus`&&e.conclusion?.outcome===`consensus`?{pillText:`已结束 · 共识`,pillClass:`status-pill is-ok`,footerMeta:`历史会议（只读 · 已达成共识）`}:e.phase===`disagreement`||e.conclusion?.outcome===`disagreement`?{pillText:`已结束 · 存在分歧`,pillClass:`status-pill is-warn`,footerMeta:`历史会议（只读 · 存在分歧）`}:Kn(e)?{pillText:`已结束 · 未讨论`,pillClass:`status-pill`,footerMeta:`历史会议（只读 · 零派发关闭）`}:e.phase===`stopped`?{pillText:`已结束 · 已停止`,pillClass:`status-pill`,footerMeta:`历史会议（只读 · 已停止）`}:e.phase===`proposals_complete`?{pillText:`已结束 · 首轮收齐`,pillClass:`status-pill`,footerMeta:`历史会议（只读 · 未交叉讨论）`}:{pillText:`已结束 · 未收口`,pillClass:`status-pill is-warn`,footerMeta:`历史会议（只读）`}}function Jn(e){let t=Wn(e.closedAt),n=e.hasMoreHistory?`${e.historyCount}+`:String(e.historyCount),r=e.canOpenDecisionPackage===!0&&e.closedAt!==null?`<button type="button" class="orca-btn orca-btn-solid is-compact" data-action="open-decision-package">
          ${U(`package`)}<span>完整决策包</span>
        </button>`:``,i=e.historyCount>0?`<button type="button" class="orca-btn orca-btn-outline is-compact" data-action="toggle-history-drawer" aria-expanded="${String(e.drawerOpen)}">
          ${U(`history`)}<span>${e.drawerOpen?`收起列表`:`历史列表（${n}）`}</span>
        </button>`:``,a=e.hasActiveMeeting?`<button type="button" class="orca-btn ${r?`orca-btn-outline`:`orca-btn-solid`} is-compact" data-action="return-to-current">
        ${U(`undo`)}<span>返回当前会议</span>
      </button>`:`<button type="button" class="orca-btn orca-btn-outline is-compact" data-action="return-to-setup">
        ${U(`edit`)}<span>${e.hasUnsavedDraft?`返回草稿配置`:`返回准备配置`}</span>
      </button>`;return`<section class="history-topbar" aria-label="历史会议导航">
    <div class="history-topbar-left">
      <span class="history-readonly-badge">${U(`lock`)}<span>历史只读</span></span>
      ${t?`<span class="history-closed-time">结束于 ${H(t)}</span>`:``}
    </div>
    <div class="history-topbar-actions">
      ${r}
      ${i}
      ${a}
    </div>
  </section>`}function Yn(){return`<section class="history-active-notice" role="status">
    ${U(`info`)}
    <span>当前有活动会议进行中，回看历史不会影响当前运行。</span>
  </section>`}function Xn(e){if(e.status===`loading`&&e.items.length===0)return`<section class="history-drawer" aria-label="历史会议列表">
      <div class="empty-timeline-card" role="status">
        <div class="empty-timeline-title">${U(`history`)}<span>正在读取历史会议…</span></div>
      </div>
    </section>`;if(e.status===`error`&&e.items.length===0)return`<section class="history-drawer" aria-label="历史会议列表">
      <div class="orca-callout is-error" role="alert">
        <div class="callout-title">${U(`alert`)}<span>无法读取历史会议</span></div>
        <p>${H(e.error?.message??`读取历史会议列表失败。`)}</p>
        <div class="callout-actions">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-history">
            ${U(`refresh`)}<span>重试</span>
          </button>
        </div>
      </div>
    </section>`;if(e.items.length===0)return`<section class="history-drawer" aria-label="历史会议列表">
      <div class="empty-timeline-card" role="status">
        <div class="empty-timeline-title">${U(`history`)}<span>暂无历史会议记录</span></div>
        <p>当前项目还没有已结束的会议；结束归档后的会议结论与发言会在此只读保留。</p>
      </div>
    </section>`;let t=e.items.map((t,n)=>{let r=Gn(t.outcome),i=t.meetingId===e.selectedMeetingId,a=Wn(t.closedAt);return`<button type="button" class="history-item ${i?`is-selected`:``}" data-action="select-history-meeting" data-history-index="${n}" aria-current="${i?`true`:`false`}">
        <div class="history-item-head">
          <span class="history-item-topic">${H(t.topic||`未命名议题`)}</span>
          <span class="stance-pill ${r.badgeClass}">${H(r.label)}</span>
        </div>
        <div class="history-item-meta">
          <span>${t.seatCount} 席位</span>
          ${a?`<span class="stat-sep">·</span><span>${H(a)}</span>`:``}
        </div>
      </button>`}).join(``),n=e.error&&e.items.length>0?`<div class="proposal-inline-error" role="alert">
          <span>${H(e.error.message)}</span>
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-more-history">重试</button>
        </div>`:``,r=e.nextCursor===null?``:`<div class="timeline-more-row">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-more-history" ${e.loadingMore?`disabled`:``}>
            ${U(`refresh`)}<span>${e.loadingMore?`加载中…`:`加载更早历史`}</span>
          </button>
        </div>`;return`<section class="history-drawer" aria-label="历史会议列表">
    <div class="history-drawer-head">
      <span>历史会议（${e.items.length}${e.nextCursor?`+`:``}）</span>
      <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="reload-history">
        ${U(`refresh`)}<span>刷新</span>
      </button>
    </div>
    <div class="history-list" role="list">${t}</div>
    ${n}
    ${r}
  </section>`}function Zn(e){let t=Gn(e.outcome),n=Wn(e.closedAt);return`<section class="recent-history-strip" aria-label="最近历史会议">
    <div class="recent-history-info">
      <div class="recent-history-title-row">
        ${U(`history`)}
        <span class="recent-history-label">最近已结束会议</span>
        <span class="stance-pill ${t.badgeClass}">${H(t.label)}</span>
      </div>
      <p class="recent-history-topic">${H(e.topic||`未命名议题`)}${n?` · ${H(n)}`:``}</p>
    </div>
    <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="open-recent-history">
      <span>回看记录</span>
    </button>
  </section>`}function Qn(e){return`<div class="plugin-state-view">
    <section class="orca-callout is-error" role="alert">
      <div class="callout-title">${U(`alert`)}<span>无法读取历史会议详情</span></div>
      <p>${H(e.message)}</p>
      <div class="callout-actions">
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-selected-history">
          ${U(`refresh`)}<span>重试</span>
        </button>
      </div>
    </section>
  </div>`}function $n(){return`<div class="plugin-state-view">
    <section class="orca-callout is-info" role="status" aria-live="polite">
      <div class="callout-title">${U(`history`)}<span>正在读取历史会议详情…</span></div>
      <p>正在加载该会议的结论、候选方案与正式发言记录。</p>
    </section>
  </div>`}function er(e){if(!e)return{selected:!1,selectionStart:0,selectionEnd:0};let t=e.value.length;return e.focus(),e.setSelectionRange(0,t),e.select(),{selected:!0,selectionStart:0,selectionEnd:t}}var tr={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function W(e){return e.replace(/[&<>"']/g,e=>tr[e]??e)}function G(e,t=``){return`<svg class="icon ${t}" aria-hidden="true"><use href="#i-${e}"/></svg>`}function nr(e,t){let n=Ke(e);return`<span class="agent-badge is-sm" title="${W(t)}"><svg class="agent-icon" aria-hidden="true"><use href="#${n}"/></svg></span>`}function rr(e){return`<div class="md-content">${rt(e)}</div>`}function ir(e){let t=new TextEncoder().encode(e).byteLength;return t>=1024?`${(t/1024).toFixed(1)} KB`:`${t} B`}function ar(e,t){return e.find(e=>e.id===t)?.name.trim()||t.trim()||`未命名席位`}function or(e,t){let n=e.meeting.configuration.seats,r=new Map,i=new Set,a=n.map(e=>{let n=ar(t,e.agent),a=e.displayName.trim()||n;return r.set(a,(r.get(a)??0)+1),i.add(a),{seat:e,agentLabel:n,baseName:a}}),o=new Map,s=new Set,c=new Map;for(let e of a){let t=r.get(e.baseName)??1,n=e.baseName;if(t>1){let t=(o.get(e.baseName)??0)+1,r=`${e.baseName} #${t}`;for(;i.has(r)||s.has(r);)t+=1,r=`${e.baseName} #${t}`;o.set(e.baseName,t),n=r}s.add(n),c.set(e.seat.seatId,{name:n,agentId:e.seat.agent,agentLabel:e.agentLabel,role:e.seat.role})}return c}function sr(e,t){return e.get(t)??{name:`未知席位`,agentId:``,agentLabel:``,role:``}}function cr(e){switch(e){case`consensus`:return`达成共识`;case`disagreement`:return`存在分歧`;case`stopped`:return`已停止`;case`proposals_complete`:return`首轮已收齐`;case`awaiting_dispatch`:return`未派发`;case`proposals_running`:return`首轮进行中`;case`discussion_running`:return`讨论未收口`;case`needs_attention`:return`存在待核对席位`;default:return`已归档`}}function lr(e){switch(e){case`endorse`:return{label:`认可`,cls:`is-ok`};case`object`:return{label:`反对`,cls:`is-warn`};case`abstain`:return{label:`弃权`,cls:`is-muted`};default:return{label:`未标明`,cls:`is-muted`}}}function ur(e){switch(e){case`answered`:return`已提交`;case`waiting`:return`未派发`;case`reserved`:return`已预占`;case`dispatched`:return`已派发`;case`failed`:return`未完成`;case`unknown`:return`待核实`;default:return`已归档`}}function dr(e){switch(e){case`answered`:return{label:`已回答`,cls:`is-ok`};case`cancelled`:return{label:`已取消`,cls:`is-muted`};case`failed`:return{label:`未完成`,cls:`is-error`};case`unknown`:return{label:`待核实`,cls:`is-warn`};case`queued`:return{label:`未执行`,cls:`is-muted`};case`reserved`:case`dispatched`:return{label:`未完成`,cls:`is-warn`};default:return{label:`未完成`,cls:`is-muted`}}}function fr(e){if(!e)return null;switch(e){case`meeting_stopped`:return`会议已停止`;case`meeting_closed`:return`会议已结束`;case`followup_timeout`:return`等待超时未完成`;case`budget_exhausted`:return`本场调用额度已用完`;case`concurrency_limit`:return`受并发上限限制`;case`agent_unavailable`:return`目标 Agent 当前不可用`;case`member_failed`:return`成员执行失败`;case`receipt_pending`:return`回执待核实`;case`permission_required`:return`未获追问授权`;case`followup_scope_denied`:return`超出允许的追问范围`;case`input_version_stale`:return`会议已进入新版本`;case`reminder_unavailable`:return`提醒通道不可用`;default:return`未记录原因`}}function pr(e){let t=e.phase===`stopped`;return e.conclusion?.outcome===`consensus`?t?{pillText:`已停止 · 共识`,pillClass:`status-pill is-ok`,footerMeta:`完整决策包（已停止 · 已达成共识）`}:{pillText:`已结束 · 共识`,pillClass:`status-pill is-ok`,footerMeta:`完整决策包（已达成共识）`}:e.conclusion?.outcome===`disagreement`?t?{pillText:`已停止 · 存在分歧`,pillClass:`status-pill is-warn`,footerMeta:`完整决策包（已停止 · 存在分歧）`}:{pillText:`已结束 · 存在分歧`,pillClass:`status-pill is-warn`,footerMeta:`完整决策包（存在分歧）`}:e.phase===`awaiting_dispatch`&&e.dispatchedCount===0&&e.answeredCount===0?{pillText:`已结束 · 未讨论`,pillClass:`status-pill`,footerMeta:`完整决策包（零派发关闭 · 无结论）`}:t?{pillText:`已结束 · 已停止`,pillClass:`status-pill`,footerMeta:`完整决策包（已停止 · 无结论）`}:e.phase===`proposals_complete`?{pillText:`已结束 · 首轮收齐`,pillClass:`status-pill`,footerMeta:`完整决策包（未交叉讨论 · 无结论）`}:{pillText:`已结束 · 未收口`,pillClass:`status-pill is-warn`,footerMeta:`完整决策包（无结论）`}}function mr(e){return e.conclusion?.outcome===`consensus`?{label:`达成共识`,shortLabel:`达成共识`,cls:`is-ok`}:e.conclusion?.outcome===`disagreement`?{label:`存在分歧`,shortLabel:`存在分歧`,cls:`is-warn`}:e.phase===`stopped`?{label:`已停止 · 无结论`,shortLabel:`无结论`,cls:`is-muted`}:{label:`${cr(e.phase)} · 无结论`,shortLabel:`无结论`,cls:`is-muted`}}function hr(e){let t=e.meeting,n=t.configuration.seats.length,r=t.phase===`stopped`;if(t.conclusion?.outcome===`consensus`){let i=t.conclusion.candidateRevision,a=e.rounds.find(e=>e.round.roundId===t.conclusion.roundId)?.round.roundNumber,o=a===void 0?`候选方案第 ${i} 版`:`第 ${a} 轮候选方案第 ${i} 版`;return r?`已针对${o}形成全体一致共识（${n}/${n}）。后续会议已停止并正式归档，原有正式结论保持不变。`:`全体在场席位（${n}/${n}）在交叉评审中一致认可${o}。`}if(t.conclusion?.outcome===`disagreement`){let n=t.conclusion.candidateRevision,i=e.rounds.find(e=>e.round.roundId===t.conclusion.roundId)?.round.roundNumber,a=i===void 0?`候选方案第 ${n} 版`:`第 ${i} 轮候选方案第 ${n} 版`;return r?`围绕${a}已形成存在分歧的正式结论。后续会议已停止并正式归档，原有正式结论保持不变。各席意见均原样保留在下方记录中。`:`围绕${a}未达成全员一致认可，已按存在分歧关闭归档。各席意见均原样保留在下方记录中。`}return t.phase===`awaiting_dispatch`&&t.dispatchedCount===0&&t.answeredCount===0?`本场会议在零派发状态下关闭，未进行首轮提案或交叉评审，未形成正式结论。`:r?`本场会议已停止并正式归档，未形成正式结论。`:`本场会议归档时未形成正式结论。`}function gr(e){return e.code===`meeting_not_closed`?`完整决策包仅对已正式闭会归档的会议开放；停止派发不等于正式闭会。`:`为保证完整决策包准确无缺，不会用截断摘要或旧占位文本替代。读取失败不代表本场没有该记录。`}function _r(e){if(e.status===`loading`)return`<section class="pkg-reader" aria-label="正在读取完整决策包">
      <div class="reader-topbar">
        <button type="button" class="reader-back-btn" data-action="close-decision-package">
          ${G(`chevron-left`)}<span>返回会议</span>
        </button>
      </div>
      <div class="pkg-state-body">
        <div class="orca-callout is-info" role="status" aria-live="polite">
          <div class="callout-title">${G(`package`)}<span>正在读取完整决策包…</span></div>
          <p>正在独立读取本场会议的议题约束、全部轮次候选方案、成员发言全文与定向追问记录。</p>
        </div>
        <div class="skeleton-line is-mid"></div>
        <div class="skeleton-line"></div>
        <div class="skeleton-line is-short"></div>
      </div>
    </section>`;if(e.status!==`ready`||!e.result){let t=e.error??{code:`storage_unavailable`,message:`未能读取完整决策包，请重新读取。`},n=gr(t);return`<section class="pkg-reader" aria-label="完整决策包读取失败">
      <div class="reader-topbar">
        <button type="button" class="reader-back-btn" data-action="close-decision-package">
          ${G(`chevron-left`)}<span>返回会议</span>
        </button>
      </div>
      <div class="pkg-state-body">
        <div class="orca-callout is-error" role="alert">
          <div class="callout-title">${G(`alert`)}<span>读取失败，无法生成完整决策包</span></div>
          <p>${W(t.message)}</p>
          <p class="pkg-error-detail">${W(n)}</p>
          <div class="callout-actions">
            <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-decision-package">
              ${G(`refresh`)}<span>重新读取</span>
            </button>
            <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="close-decision-package">
              <span>返回会议</span>
            </button>
          </div>
        </div>
      </div>
    </section>`}let t=e.result,n=t.package,r=n.meeting,i=r.configuration,a=or(n,e.availableAgents),o=new Map(n.rounds.map(e=>[e.round.roundId,e.round.roundNumber]));if(e.viewMode===`raw-md`||e.viewMode===`raw-json`){let n=e.viewMode===`raw-json`,r=n?`JSON`:`Markdown`,i=n?e.jsonText:t.markdown,a=e.rawSelected===!0;return`<section class="pkg-reader" aria-label="${r} 原文">
      <div class="reader-topbar">
        <button type="button" class="reader-back-btn" data-action="set-decision-package-view" data-mode="read">
          ${G(`chevron-left`)}<span>返回阅读</span>
        </button>
        <div class="visual-mode-mini" role="group" aria-label="原文格式">
          <button type="button" class="visual-mode-btn" data-action="set-decision-package-view" data-mode="raw-md" aria-pressed="${String(!n)}">Markdown</button>
          <button type="button" class="visual-mode-btn" data-action="set-decision-package-view" data-mode="raw-json" aria-pressed="${String(n)}">JSON</button>
        </div>
      </div>
      <div class="pkg-raw-body">
        <div class="pkg-raw-hint">${n?`JSON 完整数据（保留来源标识，与 Markdown 来自同一次读取；可手工选中部分文本）`:`Markdown 完整原文（保留原始排版与来源标识；可手工选中部分文本）`}</div>
        <textarea id="pkg-raw-textarea" class="pkg-raw-textarea" readonly aria-label="${r} 完整原文">${W(i)}</textarea>
      </div>
      <div class="pkg-footer-wrap">
        <div class="pkg-footer">
          ${a?`<span class="pkg-footer-info is-selected" role="status" aria-live="polite">${G(`check`)}<span>已全选，请按 ⌘C / Ctrl+C 复制</span></span>`:`<span class="pkg-footer-info">${r} · ${ir(i)}</span>`}
          <div class="pkg-footer-actions">
            <button type="button" class="orca-btn orca-btn-solid is-compact" id="pkg-select-raw-btn" data-action="select-decision-package-raw">
              ${G(`package`)}<span>全选原文</span>
            </button>
          </div>
        </div>
      </div>
    </section>`}let s=pr(r),c=Wn(r.closedAt),l=new Map,u=new Map;n.statements.forEach((e,t)=>{l.set(e.statementId,t),u.set(e.statementId,e)});let d=new Map;n.followups.forEach((e,t)=>{d.set(e.requestId,t)});let f=e=>{let t=u.get(e);if(!t)return`原发言记录`;let n=sr(a,t.seatId);if(t.kind===`proposal`)return`${n.name} · 首轮提案`;if(t.kind===`discussion`){let e=o.get(t.roundId)??t.candidateRevision;return`${n.name} · 第 ${e} 轮表态`}let r=d.get(t.requestId);return r===void 0?`${n.name} · 定向回答`:`${n.name} · 追问 #${r+1} 回答`},p=e=>{let t=u.get(e),n=f(e);if(!t)return`<span class="meta-tag">${W(n)}</span>`;let r=null;if(t.kind===`followup_answer`){let e=d.get(t.requestId);e!==void 0&&(r=`pkg-entry-f-${e}`)}else{let e=l.get(t.statementId);e!==void 0&&(r=`pkg-entry-s-${e}`)}return r?`<button type="button" class="source-jump-link" data-action="locate-decision-package-entry" data-target="${r}" title="点击定位对应原文">${W(n)}</button>`:`<span class="meta-tag">${W(n)}</span>`},m=n.statements.filter(e=>e.kind===`proposal`),h=n.statements.filter(e=>e.kind===`discussion`),g=typeof r.hostSummary==`string`&&r.hostSummary.trim().length>0,_=[{id:`sec-info`,label:`会议信息`,count:`${i.seats.length} 席`},{id:`sec-conclusion`,label:`会议结论`,count:r.conclusion?r.conclusion.outcome===`consensus`?`共识`:`分歧`:`无结论`},{id:`sec-candidates`,label:`候选方案`,count:`${n.rounds.length} 版`},{id:`sec-proposals`,label:`首轮提案`,count:`${m.length} 条`},{id:`sec-reviews`,label:`交叉评审`,count:`${h.length} 条`},{id:`sec-followups`,label:`定向追问`,count:`${n.followups.length} 条`},{id:`sec-host`,label:`原主持总结`,count:g?`有`:`无`}],v=e.tocOpen?`<nav class="pkg-toc-drawer" aria-label="章节目录">
        ${_.map(e=>`<button type="button" class="pkg-toc-item" data-action="jump-decision-package-chapter" data-target="${e.id}">
              <span>${W(e.label)}</span>
              <span class="pkg-toc-count">${W(e.count)}</span>
            </button>`).join(``)}
      </nav>`:``,y=i.seats.map(e=>{let t=sr(a,e.seatId),n=r.seatProgress.find(t=>t.seatId===e.seatId),i=ur(n?n.status:`waiting`);return`<div class="pkg-seat-row">
        <div class="pkg-seat-top">
          <span class="pkg-seat-who">
            ${nr(t.agentId,t.agentLabel)}
            <span class="pkg-seat-name">${W(t.name)}</span>
            <span class="pkg-seat-agent">${W(t.agentLabel)}</span>
          </span>
          <span class="meta-tag">${W(i)}</span>
        </div>
        ${t.role?`<div class="pkg-seat-role">${W(t.role)}</div>`:``}
      </div>`}).join(``),b=hr(n),x=r.conclusion&&r.conclusion.statementIds.length>0?`<div class="pkg-source-row">
          <span>依据表态：</span>
          ${r.conclusion.statementIds.map(e=>p(e)).join(``)}
        </div>`:``,S=n.rounds.length===0?`<p class="pkg-empty-fact">本场会议未进入交叉讨论，无候选方案记录。</p>`:`<div class="pkg-entry-list">
          ${n.rounds.map((e,t)=>{let r=e.round.candidate,i=t===n.rounds.length-1,a=mr(e),o=i?`<span class="pkg-entry-badges"><span class="candidate-rev-tag">终版候选</span><span class="stance-pill ${a.cls}">${W(a.label)}</span></span>`:`<span class="stance-pill ${a.cls}">${W(e.conclusion?`当轮结论：${a.label}`:a.label)}</span>`;return`<div class="pkg-entry">
                <div class="pkg-entry-head">
                  <span class="pkg-entry-title">第 ${e.round.roundNumber} 轮 · 候选第 ${r.revision} 版</span>
                  ${o}
                </div>
                ${e.scopeConfirmation?`<div class="pkg-entry-meta">评审范围：${W(e.scopeConfirmation)}</div>`:``}
                ${rr(r.text)}
                ${r.sourceStatementIds.length>0?`<div class="pkg-source-row">
                        <span>参考来源：</span>
                        ${r.sourceStatementIds.map(e=>p(e)).join(``)}
                      </div>`:``}
              </div>`}).join(``)}
        </div>`,C=m.length===0?`<p class="pkg-empty-fact">本场会议无首轮提案记录。</p>`:`<div class="pkg-entry-list">
          ${m.map(e=>{let t=sr(a,e.seatId);return`<div class="pkg-entry" id="pkg-entry-s-${l.get(e.statementId)??0}">
                <div class="pkg-entry-head">
                  <span class="pkg-entry-title">${nr(t.agentId,t.agentLabel)}<span>${W(t.name)}</span><span class="pkg-seat-agent">${W(t.agentLabel)}</span></span>
                  <span class="meta-tag">首轮提案</span>
                </div>
                ${rr(e.text)}
              </div>`}).join(``)}
        </div>`,w=n.rounds.length===0?`<p class="pkg-empty-fact">本场会议无交叉评审记录。</p>`:`<div class="pkg-entry-list">
          ${n.rounds.map(e=>{let t=h.filter(t=>t.roundId===e.round.roundId),n=mr(e);return`<div class="pkg-round-divider">
                  <span>第 ${e.round.roundNumber} 轮 · 针对候选第 ${e.round.candidate.revision} 版</span>
                  <span>${t.length} 席表态 · ${W(n.shortLabel)}</span>
                </div>
                ${t.length===0?`<p class="pkg-empty-fact pkg-round-empty">本轮无成员表态记录。</p>`:t.map(e=>{let t=sr(a,e.seatId),n=lr(e.stance);return`<div class="pkg-entry" id="pkg-entry-s-${l.get(e.statementId)??0}">
                            <div class="pkg-entry-head">
                              <span class="pkg-entry-title">${nr(t.agentId,t.agentLabel)}<span>${W(t.name)}</span></span>
                              <span class="stance-pill ${n.cls}">${W(n.label)}</span>
                            </div>
                            ${rr(e.text)}
                            ${e.suggestion?`<div class="pkg-suggestion-note">
                                    <span class="pkg-suggestion-head">修订建议（成员意见，非实施承诺）</span>
                                    ${rr(e.suggestion)}
                                  </div>`:``}
                          </div>`}).join(``)}`}).join(``)}
        </div>`,T=n.followups.length===0?`<p class="pkg-empty-fact">本场会议未发起过定向追问。</p>`:`<div class="pkg-entry-list">
          ${n.followups.map((e,t)=>{let n=sr(a,e.targetSeatId),r=dr(e.phase),i=fr(e.reason),s=e.answerStatementId?u.get(e.answerStatementId):void 0,c=e.candidate?o.get(e.candidate.roundId)??e.candidate.candidateRevision:null;return`<div class="pkg-entry" id="pkg-entry-f-${t}">
                <div class="pkg-entry-head">
                  <span class="pkg-entry-title">追问 #${t+1} · 向 ${W(n.name)} 提问</span>
                  <span class="stance-pill ${r.cls}">${W(r.label)}</span>
                </div>
                <div class="pkg-source-row">
                  <span>引用：</span>
                  ${p(e.referenceStatementId)}
                  ${e.candidate?`<span>· 对应第 ${c} 轮候选第 ${e.candidate.candidateRevision} 版</span>`:`<span>· 提问时尚无候选方案</span>`}
                </div>
                <div>
                  <div class="pkg-field-label">问题</div>
                  ${rr(e.question)}
                </div>
                ${e.phase===`answered`&&s?`<div>
                        <div class="pkg-field-label">${W(n.name)} 回答</div>
                        ${rr(s.text)}
                      </div>`:`<div class="pkg-unanswered-fact">未产生回答：${W(r.label)}${i?`（${W(i)}）`:``}</div>`}
              </div>`}).join(``)}
        </div>`;return`<section class="pkg-reader" aria-label="完整决策包">
    <div class="reader-topbar">
      <button type="button" class="reader-back-btn" data-action="close-decision-package">
        ${G(`chevron-left`)}<span>返回会议</span>
      </button>
      <div class="reader-top-actions">
        <button type="button" class="reader-util-btn" data-action="toggle-decision-package-toc" aria-expanded="${String(e.tocOpen)}">
          ${G(`list`)}<span>目录</span>
        </button>
        <button type="button" class="reader-util-btn" data-action="set-decision-package-view" data-mode="raw-md" title="查看 Markdown 原文或 JSON">
          ${G(`code`)}<span>原文 / JSON</span>
        </button>
      </div>
    </div>
    ${v}

    <article class="pkg-doc">
      <header class="pkg-doc-header">
        <h2 class="pkg-doc-title">${W(i.topic||r.topic||`未命名议题`)}</h2>
        <div class="pkg-doc-meta">
          <span class="${s.pillClass}">${W(s.pillText)}</span>
          ${c?`<span>归档于 ${W(c)}</span>`:``}
          <span>·</span>
          <span>${i.seats.length} 席位</span>
          ${n.rounds.length>0?`<span>·</span><span>${n.rounds.length} 轮候选</span>`:``}
        </div>
      </header>

      <section class="pkg-chapter" id="sec-info">
        <div class="pkg-chapter-head">
          <h3 class="pkg-chapter-title">会议信息</h3>
          ${i.maxDiscussionRounds===void 0?``:`<span class="pkg-chapter-note">交叉讨论上限 ${i.maxDiscussionRounds} 轮</span>`}
        </div>
        <div class="pkg-info-list">
          <div>
            <div class="pkg-field-label">补充约束</div>
            ${i.constraints.trim()?rr(i.constraints):`<p class="pkg-empty-fact">无补充约束。</p>`}
          </div>
          <div>
            <div class="pkg-field-label">参会席位（${i.seats.length} 席）</div>
            <div class="pkg-seat-list">${y}</div>
          </div>
        </div>
      </section>

      <section class="pkg-chapter" id="sec-conclusion">
        <div class="pkg-chapter-head">
          <h3 class="pkg-chapter-title">会议结论</h3>
          <span class="pkg-chapter-note">已派发 ${r.dispatchedCount} · 已提交 ${r.answeredCount}${r.budget?` · 额度 ${r.budget.reservedCount}/${r.budget.callLimit}`:``}</span>
        </div>
        <div class="pkg-conclusion-lead">
          <p class="pkg-conclusion-summary">${W(b)}</p>
          ${x}
        </div>
      </section>

      <section class="pkg-chapter" id="sec-candidates">
        <div class="pkg-chapter-head">
          <h3 class="pkg-chapter-title">候选方案</h3>
          <span class="pkg-chapter-note">${n.rounds.length>0?`共 ${n.rounds.length} 版`:`无记录`}</span>
        </div>
        ${S}
      </section>

      <section class="pkg-chapter" id="sec-proposals">
        <div class="pkg-chapter-head">
          <h3 class="pkg-chapter-title">首轮提案</h3>
          <span class="pkg-chapter-note">${m.length>0?`共 ${m.length} 条`:`无记录`}</span>
        </div>
        ${C}
      </section>

      <section class="pkg-chapter" id="sec-reviews">
        <div class="pkg-chapter-head">
          <h3 class="pkg-chapter-title">交叉评审</h3>
          <span class="pkg-chapter-note">${h.length>0?`共 ${h.length} 条表态`:`无记录`}</span>
        </div>
        ${w}
      </section>

      <section class="pkg-chapter" id="sec-followups">
        <div class="pkg-chapter-head">
          <h3 class="pkg-chapter-title">定向追问</h3>
          <span class="pkg-chapter-note">${n.followups.length>0?`共 ${n.followups.length} 条`:`无记录`}</span>
        </div>
        ${T}
      </section>

      <section class="pkg-chapter" id="sec-host">
        <div class="pkg-chapter-head">
          <h3 class="pkg-chapter-title">原主持总结</h3>
          <span class="pkg-chapter-note">主持整理，非成员表态</span>
        </div>
        ${g?rr(r.hostSummary):`<p class="pkg-empty-fact">本场正式闭会时未提交原主持总结。</p>`}
      </section>
    </article>

    <div class="pkg-footer-wrap">
      <div class="pkg-footer">
        <span class="pkg-footer-info">Markdown ${ir(t.markdown)} · JSON ${ir(e.jsonText)}</span>
        <div class="pkg-footer-actions">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="set-decision-package-view" data-mode="raw-md">
            ${G(`code`)}<span>查看原文</span>
          </button>
        </div>
      </div>
    </div>
  </section>`}var vr={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function K(e){return e.replace(/[&<>"']/g,e=>vr[e]??e)}function q(e,t=``){return`<svg class="icon ${t}" aria-hidden="true"><use href="#i-${e}"/></svg>`}function yr(){return{status:null,busy:`idle`,pendingPlan:null,planExpired:!1,error:null,lastRemoval:null,advancedOpen:!1,showFullPaths:!1}}function br(e){let{state:t,getClient:n,now:r,notify:i,onInstalledReady:a,onRemoved:o}=e,s=0,c=0;return{async syncFromBusinessFailure(e){let r=n();if(!r)return`error`;if(t.busy===`applying`||t.busy===`removing`)return e.code===`integration_required`?`integration`:`error`;let i=++c,a=await r.readIntegration();return i===c?a.ok?(t.status=a.value,a.value.state===`approval_required`||a.value.state===`disabled`?(t.pendingPlan?.operation===`remove`&&(t.pendingPlan=null,t.planExpired=!1),`integration`):`error`):e.code===`integration_required`?(t.status?.state!==`disabled`&&(t.status={state:`approval_required`,mode:`inactive`,detail:e.message}),t.pendingPlan?.operation===`remove`&&(t.pendingPlan=null,t.planExpired=!1),`integration`):(t.status={state:`unavailable`,mode:`inactive`,detail:e.message},`error`):e.code===`integration_required`?`integration`:`error`},markBusinessReady(){c+=1,t.status={state:`ready`,mode:`application`},t.lastRemoval=null,t.busy===`planning_install`?(s+=1,t.busy=`idle`,t.pendingPlan=null,t.planExpired=!1,t.error=null):t.pendingPlan?.operation===`install`&&(t.pendingPlan=null,t.planExpired=!1,t.error=null)},async planInstall(){let e=n();if(!e||t.busy!==`idle`)return!1;let a=++s;t.busy=`planning_install`,t.error=null,t.planExpired=!1,i(!0);let o=await e.planIntegration(`install`);return a===s&&(t.busy=`idle`,t.status?.state===`ready`?(t.pendingPlan=null,t.planExpired=!1,t.error=null,i(!0),!1):o.ok?(t.pendingPlan=o.value,t.planExpired=xr(o.value,r()),t.error=null,i(!0),!0):(t.pendingPlan=null,t.error=o.error,i(!0),!1))},async applyInstall(){let e=n(),o=t.pendingPlan;if(!e||t.busy!==`idle`||!o||o.operation!==`install`||o.conflicts.length>0)return!1;if(xr(o,r()))return t.pendingPlan=null,t.planExpired=!0,t.error={code:`command_expired`,message:`安装计划已过期；必须重新预览最新安装计划后再手动确认。`},i(!0),!1;let l=++s,u=o.planId;t.busy=`applying`,t.error=null,i(!0);let d=await e.applyIntegration(u);return l===s&&(t.busy=`idle`,t.pendingPlan=null,d.ok?(c+=1,t.status=d.value,t.lastRemoval=null,d.value.state===`ready`?(t.error=null,t.planExpired=!1,i(!0),await a(),!0):(t.error={code:`integration_unavailable`,message:d.value.detail||`安装完成后应用通道尚未就绪，请重新检查。`},i(!0),!1)):(t.error=d.error,t.planExpired=d.error.message.includes(`过期`),i(!0),!1))},async planRemove(){let e=n();if(!e||t.busy!==`idle`)return!1;let a=++s;t.advancedOpen=!0,t.busy=`planning_remove`,t.error=null,t.planExpired=!1,i(!0);let o=await e.planIntegration(`remove`);return a===s&&(t.busy=`idle`,t.status&&t.status.state!==`ready`?(t.pendingPlan=null,t.planExpired=!1,i(!0),!1):o.ok?(t.pendingPlan=o.value,t.planExpired=xr(o.value,r()),t.error=null,i(!0),!0):(t.pendingPlan=null,t.error=o.error,i(!0),!1))},async applyRemove(){let e=n(),a=t.pendingPlan;if(!e||t.busy!==`idle`||!a||a.operation!==`remove`||a.conflicts.length>0)return!1;if(xr(a,r()))return t.pendingPlan=null,t.planExpired=!0,t.error={code:`command_expired`,message:`移除计划已过期；必须重新预览移除计划后再手动确认。`},i(!0),!1;let l=++s,u=a.planId;t.busy=`removing`,t.error=null,i(!0);let d=await e.removeIntegration(u);return l===s&&(t.busy=`idle`,t.pendingPlan=null,d.ok?(c+=1,t.status=d.value.state,t.lastRemoval=d.value,t.error=null,t.planExpired=!1,t.advancedOpen=!1,o(d.value),!0):(t.error=d.error,t.planExpired=d.error.message.includes(`过期`),i(!0),!1))},cancelPlan(){t.busy!==`applying`&&t.busy!==`removing`&&(s+=1,t.busy=`idle`,t.pendingPlan=null,t.planExpired=!1,t.error=null,i(!0))},dismissRemoval(){t.lastRemoval&&(t.lastRemoval=null,i(!0))},toggleShowFullPaths(){t.showFullPaths=!t.showFullPaths,i(!0)}}}function xr(e,t=Date.now()){return e?t>e.expiresAt:!1}function Sr(e){if(!Number.isFinite(e))return``;let t=new Date(e);return Number.isNaN(t.getTime())?``:`${String(t.getHours()).padStart(2,`0`)}:${String(t.getMinutes()).padStart(2,`0`)}:${String(t.getSeconds()).padStart(2,`0`)}`}function Cr(e){return e===`user-current-local-instance`?`本机用户级`:e}function J(e){let t=Math.max(e.lastIndexOf(`/`),e.lastIndexOf(`\\`));if(t>=0&&t<e.length-1){let n=K(e.slice(0,t+1)).replace(/([/\\])/g,`$1<wbr>`),r=K(e.slice(t+1));return r.length<=36?`${n}<span class="path-tail">${r}</span>`:`${n}${r}`}let n=K(e);return n.length<=36?`<span class="path-tail">${n}</span>`:n}function wr(e){let t=Math.max(e.lastIndexOf(`/`),e.lastIndexOf(`\\`));return t<=0?{dir:``,base:e}:{dir:e.slice(0,t),base:e.slice(t+1)}}function Tr(e){if(e.length===0)return null;let t=/^(\/Users\/[^/]+|\/home\/[^/]+|[A-Za-z]:\\Users\\[^\\]+)(?=[/\\]|$)/.exec(e[0]);if(!t?.[1])return null;let n=t[1];return e.every(e=>e===n||e.startsWith(`${n}/`)||e.startsWith(`${n}\\`))?n:null}function Er(e,t,n){return n||!t?e:e===t?`~`:e.startsWith(`${t}/`)||e.startsWith(`${t}\\`)?`~${e.slice(t.length)}`:e}function Dr(e,t){let n=e.replace(/\\/g,`/`).replace(/\/+$/,``),r=t.replace(/\\/g,`/`).replace(/\/+$/,``);return r.length>n.length&&r.startsWith(`${n}/`)}function Or(e){return e.replace(/\\/g,`/`).replace(/\/+$/,``).endsWith(`/orca-refra`)}function kr(e){return e.replace(/\\/g,`/`).replace(/\/+$/,``).endsWith(`/skills/refra`)}function Ar(e){let t=[...new Set(e.directories)],n=t.filter(e=>!t.some(t=>t!==e&&Dr(e,t))),r=new Map;for(let e of n)r.set(e,[]);for(let t of e.files){let e=null;for(let r of n)Dr(r,t.path)&&(!e||r.length>e.length)&&(e=r);let i=e??wr(t.path).dir;r.has(i)||r.set(i,[]);let a=e?t.path.slice(e.replace(/[/\\]+$/,``).length+1):wr(t.path).base;r.get(i).push({path:t.path,name:a,action:t.action})}let i=[...r.entries()],a=i.filter(([e])=>!Or(e)&&!kr(e)).length,o=0;return i.map(([e,t])=>{let n;return Or(e)?n=`应用数据目录`:kr(e)?n=`共享技能目录`:(o+=1,n=a>1?`目标目录 #${o}`:`目标目录`),{dir:e,label:n,files:t}})}function jr(e){let t=/^([^：:]+)[：:]\s*(\/.+|[A-Za-z]:\\.+)$/.exec(e);return!t?.[1]||!t[2]?{reason:e,path:null}:{reason:t[1].trim(),path:t[2].trim()}}function Mr(e,t,n,r,i){if(r===`applying`)return`正在按已核对的计划写入本机用户级文件并启用 Refra，请等待后台完成。`;if(n)return`检测到 ${e.conflicts.length} 项冲突，暂不可确认安装；系统不会覆盖外来或被修改的文件。`;if(t)return i?`当前安装计划已于 ${i} 过期，不可直接确认；请点击下方「重新预览」核对最新磁盘状态。`:`当前安装计划已过期，不可直接确认；请点击下方「重新预览」核对最新磁盘状态。`;let a=e.files.filter(e=>e.action===`create`).length,o=e.files.filter(e=>e.action===`update`).length;return e.files.length===0?`目标文件均已存在且与当前版本一致，本次无需写入文件；确认后直接启用本机用户级接入，不改动业务项目。`:a>0&&o===0?`将在以下本机用户级目录新建 ${a} 个接入文件以启用 Refra；不改动业务项目，不自动建会或调用成员。`:o>0&&a===0?`将更新以下本机用户级目录中的 ${o} 个接入文件（应用入口与共享技能元数据），不改动业务项目，不自动建会或调用成员。`:`将在以下本机用户级目录新建 ${a} 个、更新 ${o} 个接入文件，不改动业务项目，不自动建会或调用成员。`}function Nr(e){return e.busy===`applying`?{pillText:`启用中`,pillClass:`status-pill is-working`,footerDotClass:`status-dot status-working`,footerHostText:`正在启用应用级接入…`,footerMetaText:`请等待后台完成写入`}:e.busy===`removing`?{pillText:`移除中`,pillClass:`status-pill is-working`,footerDotClass:`status-dot status-working`,footerHostText:`正在移除应用级接入…`,footerMetaText:`用户修改与历史将保留`}:e.status?.state===`disabled`?{pillText:`已停用`,pillClass:`status-pill`,footerDotClass:`status-dot status-info`,footerHostText:`应用级接入已停用`,footerMetaText:`可在上方重新授权启用`}:e.status?.state===`unavailable`?{pillText:`暂不可用`,pillClass:`status-pill is-error`,footerDotClass:`status-dot status-error`,footerHostText:`应用级接入暂不可用`,footerMetaText:``}:{pillText:`待启用`,pillClass:`status-pill`,footerDotClass:`status-dot status-info`,footerHostText:`需一次性安装授权`,footerMetaText:`仅写入用户目录，不改业务项目`}}function Pr(e,t){return e.length===0?`<p class="integration-empty-note">${K(t)}</p>`:`<ul class="integration-path-list">${e.map(e=>`<li><code>${K(e)}</code></li>`).join(``)}</ul>`}function Fr(e){return e.length===0?``:`<div class="orca-callout is-error integration-conflicts" role="alert">
    <div class="callout-title">${q(`alert`)}<span>检测到 ${e.length} 项冲突，暂不可确认</span></div>
    <ul class="integration-conflict-list">${e.map(e=>`<li>${K(e)}</li>`).join(``)}</ul>
    <p class="callout-note">请先处理上述冲突后重新预览计划；系统不会自动覆盖外来或被修改的文件。</p>
  </div>`}function Ir(e){let t=e.issues.length>0,n=t?`orca-callout is-warn`:`waiting-strip is-complete`,r=t?`应用级接入已停用（部分路径存在提示）`:`应用级接入已移除并停用`,i=t?`<div class="integration-block">
        <div class="integration-block-label">未自动清理或异常路径（${e.issues.length}）</div>
        <ul class="integration-issue-list">${e.issues.map(e=>`<li class="integration-issue-item"><code>${K(e.path)}</code><span class="integration-issue-msg">${K(e.message)}</span></li>`).join(``)}</ul>
      </div>`:``;return`<section class="${n} integration-receipt" id="integration-removal-receipt" role="${t?`alert`:`status`}">
    <div class="integration-receipt-head">
      <div class="callout-title">${q(t?`alert`:`check`)}<span>${r}</span></div>
      <button type="button" class="orca-icon-btn" data-action="integration-dismiss-removal" aria-label="关闭移除结果提示">
        ${q(`close`)}
      </button>
    </div>
    <p>已停用 Refra 应用级通道。用户自行修改的文件与历史会议记录均已保留；卸载插件不会自动清理用户目录。</p>
    <div class="integration-block">
      <div class="integration-block-label">已移除受管文件（${e.removed.length}）</div>
      ${Pr(e.removed,`本次无需移除受管文件。`)}
    </div>
    <div class="integration-block">
      <div class="integration-block-label">已保留路径（${e.preserved.length}）</div>
      ${Pr(e.preserved,`无额外保留路径记录。`)}
    </div>
    ${i}
  </section>`}function Lr(e,t,n,r){let i=t!==`idle`,a=e.conflicts.length>0,o=i||n||a,s=Sr(e.expiresAt),c=Ar(e),l=Tr([...e.directories,...e.files.map(e=>e.path)]),u=t===`applying`?`<span class="stance-pill is-working">写入中</span>`:n?`<span class="stance-pill is-warn">计划已过期</span>`:a?`<span class="stance-pill is-error">${e.conflicts.length} 项冲突</span>`:`<span class="stance-pill is-ok">可确认</span>`,d=Mr(e,n,a,t,s),f=s?n?`已于 ${s} 过期`:`有效期至 ${s}`:``,p=a?`<section class="install-conflict-block" role="alert" aria-label="安装冲突详情">
        <div class="install-conflict-head">${q(`alert`)}<span>冲突详情（需先处理后再重新预览）</span></div>
        <ul class="install-conflict-list">
          ${e.conflicts.map(e=>{let t=jr(e);return`<li class="install-conflict-item">
                <span class="install-conflict-reason">${K(t.reason)}</span>
                ${t.path?`<span class="install-conflict-path" title="${K(t.path)}">${J(t.path)}</span>`:``}
              </li>`}).join(``)}
        </ul>
      </section>`:``,m=e.files.length,h=m===0?`${c.length} 个目录 · 无文件变更`:`${c.length} 个目录 · ${m} 个文件`,g=c.map(e=>{let t=Er(e.dir,l,r),n=e.files.length>0?`${e.files.length} 个文件`:`无变更`,i=e.files.length===0?`<p class="install-zero-note">该目录内受管文件均与当前版本一致，无需写入。</p>`:`<ul class="install-file-list">
              ${e.files.map(e=>{let t=e.action===`create`?`新增`:`更新`,n=e.action===`create`?`is-create`:`is-update`;return`<li class="install-file-item" title="${K(e.path)}">
                    <span class="install-file-name">${J(e.name)}</span>
                    <span class="install-file-action ${n}">${t}</span>
                  </li>`}).join(``)}
            </ul>`;return`<div class="install-dir-group">
        <div class="install-dir-head">
          <div class="install-dir-title-row">
            <span class="install-dir-label">${K(e.label)}</span>
            <span class="install-dir-count">${K(n)}</span>
          </div>
          <div class="install-dir-path" title="${K(e.dir)}">${J(t)}</div>
        </div>
        ${i}
      </div>`}).join(``),_=t===`applying`?`正在写入并启用…`:m===0?`确认启用 Refra`:e.files.every(e=>e.action===`update`)?`确认更新并启用`:`确认安装并启用`,v=a?`处理冲突并重新预览后方可确认。`:n?`旧计划不可复用，重新预览后方可确认。`:t===`applying`?`正在写入已核对的文件，请勿重复操作。`:`启用后持久生效，可随时在「设置与诊断」移除。`;return`<section class="install-sheet" id="integration-install-plan" aria-label="确认安装计划">
    <article class="install-doc">
      <header class="install-header">
        <div class="install-header-top">
          <h2 class="install-title">${q(`shield`)}<span>确认安装计划</span></h2>
          ${u}
        </div>
        <p class="install-lead">${K(d)}</p>
        <div class="install-meta-line">
          <span>范围：${K(Cr(e.scope))}</span>
          ${f?`<span class="install-meta-sep">·</span><span>${K(f)}</span>`:``}
        </div>
      </header>

      ${p}

      <section class="install-section" aria-label="写入范围与文件清单">
        <div class="install-section-head">
          <div class="install-section-title-group">
            <h3 class="install-section-title">写入范围</h3>
            <span class="install-section-count">${K(h)}</span>
          </div>
          ${l?`<button type="button" class="install-path-toggle" data-action="integration-toggle-full-paths" aria-pressed="${String(r)}">${r?`简写 ~ 路径`:`显示完整路径`}</button>`:``}
        </div>
        <div class="install-dir-groups">${g}</div>
      </section>

      <details class="install-details" data-fold-id="integration-plan-details">
        <summary>${q(`chevron`,`install-details-chevron`)}<span>完整路径与运行资源</span></summary>
        <div class="install-details-body">
          <div class="install-detail-group">
            <span class="install-detail-label">涉及用户级目录（${e.directories.length}）</span>
            <ul class="install-detail-list">
              ${e.directories.map(e=>`<li title="${K(e)}">${J(e)}</li>`).join(``)}
            </ul>
          </div>
          <div class="install-detail-group">
            <span class="install-detail-label">待写入完整路径（${e.files.length}）</span>
            ${e.files.length===0?`<p class="install-policy-note">本次计划无文件写入变更。</p>`:`<ul class="install-detail-list">${e.files.map(e=>`<li title="${K(e.path)}">[${e.action===`create`?`新增`:`更新`}] ${J(e.path)}</li>`).join(``)}</ul>`}
          </div>
          <div class="install-detail-group">
            <span class="install-detail-label">本机运行资源</span>
            <ul class="install-detail-list">
              <li class="install-detail-kv"><span class="install-detail-k">Node 运行时</span><span>${J(e.resources.node)}</span></li>
              <li class="install-detail-kv"><span class="install-detail-k">Orca CLI</span><span>${J(e.resources.cli)}</span></li>
              <li class="install-detail-kv"><span class="install-detail-k">宿主命令入口</span><span>${J(e.resources.client)}</span></li>
              <li class="install-detail-kv"><span class="install-detail-k">技能启动器</span><span>${J(e.resources.launcher)}</span></li>
            </ul>
          </div>
          <p class="install-policy-note">说明：本页仅授权写入上述用户级目录，不会改动业务项目，也不会自动建会或调用模型成员。卸载插件不会自动清理用户目录，可随时在「设置与诊断」的高级区移除受管文件。</p>
        </div>
      </details>
    </article>

    <div class="install-footer">
      <p class="install-footer-caption">${K(v)}</p>
      <div class="install-footer-actions" role="group" aria-label="安装计划操作">
        <button type="button" class="orca-btn orca-btn-ghost install-action-btn install-action-cancel" data-action="integration-cancel-plan" ${i?`disabled`:``}>取消</button>
        <button type="button" class="orca-btn orca-btn-outline install-action-btn install-action-replan" data-action="integration-plan-install" ${i?`disabled`:``}>
          ${q(`refresh`)}<span>${t===`planning_install`?`重新预览中…`:`重新预览`}</span>
        </button>
        <button type="button" class="orca-btn orca-btn-solid install-action-btn install-action-primary" id="integration-confirm-install-btn" data-action="integration-apply-install" ${o?`disabled`:``}>
          ${t===`applying`?q(`loader`,`icon-spin`):q(`check`)}<span>${K(_)}</span>
        </button>
      </div>
    </div>
  </section>`}function Rr(e){let{integration:t,readError:n,hasLocalDraft:r}=e,i=e.nowMs??Date.now(),a=t.busy!==`idle`,o=t.status?.state===`disabled`,s=t.pendingPlan?.operation===`install`?t.pendingPlan:null,c=t.planExpired||xr(s,i),l=t.lastRemoval?Ir(t.lastRemoval):``,u=t.error?`<section class="orca-callout is-error" id="integration-error-banner" role="alert">
        <div class="callout-title">${q(`alert`)}<span>${t.planExpired?`安装计划已失效`:`操作未完成`}</span></div>
        <p>${K(t.error.message)}</p>
        <p class="callout-note">旧计划不可复用；请重新预览最新安装计划并核对目录清单后再确认。</p>
        <div class="callout-actions">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="integration-plan-install" ${a?`disabled`:``}>
            ${q(`refresh`)}<span>${t.busy===`planning_install`?`正在生成计划…`:`重新预览安装计划`}</span>
          </button>
        </div>
      </section>`:``,d=r?`<p class="integration-draft-note">未保存的本地配置草稿已保留，启用后可继续编辑。</p>`:``;if(s)return`<div class="install-plan-host">
      ${l||u||d?`<div class="install-plan-banners">${l}${u}${d}</div>`:``}
      ${Lr(s,t.busy,c,t.showFullPaths)}
    </div>`;let f=t.status?.detail||n?.message||``,p=o?`重新启用 Refra`:`启用 Refra`,m=o?`Refra 应用级接入当前已停用；原用户修改与历史记录已保留。如需恢复使用，请先预览安装计划并确认授权。`:`首次使用 Refra 前需完成一次性用户级安装授权，仅写入本机应用数据目录与共享技能目录，不会改动任何业务项目。`;return`<div class="plugin-state-view integration-view">
    ${l}
    ${u}
    <section class="integration-card" id="integration-onboarding-card" aria-label="启用 Refra 应用级接入">
      <div class="integration-card-head">
        <div class="integration-card-title">${q(`shield`)}<h2>${p}</h2></div>
        <span class="stance-pill is-muted">${o?`已停用`:`一次性授权`}</span>
      </div>
      <p class="integration-summary">${m}</p>
      ${f?`<p class="integration-backend-detail">${K(f)}</p>`:``}
      <ul class="integration-highlights">
        <li>仅写入本机用户目录与共享技能目录，业务项目全程只读。</li>
        <li>点击下方按钮先预览真实目录、文件清单与冲突，核对并确认后才写入。</li>
        <li>启用后自动持久生效，每次开会无需重复安装，也不会自动调用成员模型。</li>
      </ul>
      ${d}
      <div class="integration-actions">
        <button type="button" class="orca-btn orca-btn-solid" id="integration-enable-btn" data-action="integration-plan-install" ${a?`disabled`:``}>
          ${q(`shield`)}<span>${t.busy===`planning_install`?`正在生成安装计划…`:t.busy===`reading`?`正在检查状态…`:`启用 Refra（预览计划）`}</span>
        </button>
        <button type="button" class="orca-btn orca-btn-outline" data-action="reload" ${a?`disabled`:``}>
          ${q(`refresh`)}<span>重新检查</span>
        </button>
      </div>
    </section>
  </div>`}function zr(e){let{integration:t}=e,n=e.nowMs??Date.now(),r=t.busy!==`idle`,i=t.pendingPlan?.operation===`remove`?t.pendingPlan:null,a=t.planExpired||xr(i,n),o=t.advancedOpen||i!==null||t.busy===`planning_remove`||t.busy===`removing`||t.error!==null,s=t.error?`<div class="orca-callout is-error integration-settings-alert" id="integration-remove-error" role="alert">
        <div class="callout-title">${q(`alert`)}<span>移除操作未完成</span></div>
        <p>${K(t.error.message)}</p>
        <div class="callout-actions">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="integration-plan-remove" ${r?`disabled`:``}>
            ${q(`refresh`)}<span>重新预览移除计划</span>
          </button>
        </div>
      </div>`:``,c;if(i){let e=i.conflicts.length>0,n=r||a||e,o=Sr(i.expiresAt);c=`<div class="integration-remove-review" id="integration-remove-plan" aria-label="移除应用级接入计划确认">
      <div class="integration-remove-head">
        <strong>确认移除应用级接入</strong>
        ${a?`<span class="stance-pill is-warn">计划已过期</span>`:e?`<span class="stance-pill is-error">存在 ${i.conflicts.length} 项冲突</span>`:`<span class="stance-pill is-warn">需显式确认</span>`}
      </div>
      ${a?`<div class="orca-callout is-warn integration-settings-alert" role="alert">
              <div class="callout-title">${q(`alert`)}<span>移除计划已过期</span></div>
              <p>请重新预览移除计划后再确认，系统不会自动确认新范围。</p>
            </div>`:``}
      ${Fr(i.conflicts)}
      <div class="integration-block">
        <div class="integration-block-label">受管用户级目录（${i.directories.length}）</div>
        ${Pr(i.directories,`无受管目录。`)}
      </div>
      ${o?`<p class="integration-footnote">计划有效期至 ${K(o)}；若文件变化或过期必须重新预览。</p>`:``}
      <p class="integration-remove-policy">移除后将停用应用级通道并清理本组件托管的未改动文件；<strong>用户自行修改过的文件及既有会议历史记录会被保留</strong>。卸载插件时不会自动清理用户目录。</p>
      <div class="integration-actions">
        <button type="button" class="orca-btn orca-btn-danger is-compact" id="integration-confirm-remove-btn" data-action="integration-apply-remove" ${n?`disabled`:``}>
          ${q(`trash`)}<span>${t.busy===`removing`?`正在移除…`:`确认移除应用级接入`}</span>
        </button>
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="integration-plan-remove" ${r?`disabled`:``}>
          ${q(`refresh`)}<span>重新预览</span>
        </button>
        <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="integration-cancel-plan" ${r?`disabled`:``}>取消</button>
      </div>
    </div>`}else c=`<div class="integration-remove-intro">
      <p class="integration-remove-policy">当前已启用用户级应用通道。移除属于高级维护操作，会保留用户自行修改的文件与已有会议历史记录；请注意卸载插件时不会自动清理用户目录，如需停用清理请在此主动执行。</p>
      <div class="integration-actions">
        <button type="button" class="orca-btn orca-btn-outline is-compact" id="integration-plan-remove-btn" data-action="integration-plan-remove" ${r?`disabled`:``}>
          ${q(`trash`)}<span>${t.busy===`planning_remove`?`正在生成移除计划…`:`移除应用级接入…`}</span>
        </button>
      </div>
    </div>`;return`<details class="integration-advanced-fold" id="integration-settings-section" data-fold-id="integration-settings" ${o?`open`:``}>
    <summary class="integration-advanced-summary">
      <span class="disclosure-summary-left">${q(`chevron`,`disclosure-chevron`)}<span>高级 · 应用级接入管理</span></span>
      <span class="stance-pill is-ok">已启用</span>
    </summary>
    <div class="integration-advanced-body">
      ${s}
      ${c}
    </div>
  </details>`}var Br={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function Y(e){return e.replace(/[&<>"']/g,e=>Br[e]??e)}function Vr(){return{topic:``,constraints:``,seats:[]}}function Hr(e){return e?{topic:e.topic,constraints:e.constraints,seats:e.seats.map(e=>({seatId:e.seatId,displayName:e.displayName,agent:e.agent,role:e.role})),...e.maxDiscussionRounds===void 0?{}:{maxDiscussionRounds:e.maxDiscussionRounds}}:Vr()}function Ur(e,t){let n=e.maxDiscussionRounds??3,r=t.maxDiscussionRounds??3;if(e.topic!==t.topic||e.constraints!==t.constraints||n!==r||e.seats.length!==t.seats.length)return!1;for(let n=0;n<e.seats.length;n+=1){let r=e.seats[n],i=t.seats[n];if(!r||!i||r.seatId!==i.seatId||r.displayName!==i.displayName||r.agent!==i.agent||r.role!==i.role)return!1}return!0}function Wr(e,t){return e.hostId===t.hostId&&e.projectId===t.projectId&&e.workspaceId===t.workspaceId}function Gr(e){return{hostStatus:e?`loading`:`no_host`,isRefreshing:!1,panel:null,configProject:null,configRevision:null,savedConfiguration:null,draft:Vr(),maxRoundsInput:`3`,maxRoundsError:null,dirty:!1,remoteConfigNotice:null,readError:null,saveStatus:`idle`,saveError:null,catalogStatus:e?`loading`:`idle`,availableAgents:[],catalogError:null,statementsMeetingId:null,statementsStatus:`idle`,statements:[],statementsNextCursor:null,statementsLoadingMore:!1,statementsError:null,expandedStatements:{},statementTexts:{},meetingHistory:null,followupsStatus:`idle`,followups:[],followupsNextCursor:null,followupsLoadingMore:!1,followupsError:null,followupDetails:{},meetingFollowupCapability:null,followupTargetCapability:null,followupDraft:null,locatedStatement:null,viewMode:`current`,userPinnedSetup:!1,historyOpenedManually:!1,historyListStatus:`idle`,historyItems:[],historyNextCursor:null,historyLoadingMore:!1,historyListError:null,historyDrawerOpen:!1,selectedHistoryMeetingId:null,selectedHistoryStatus:`idle`,selectedHistoryDetail:null,selectedHistoryError:null,historyStatementsStatus:`idle`,historyStatements:[],historyStatementsNextCursor:null,historyStatementsLoadingMore:!1,historyStatementsError:null,historyExpandedStatements:{},historyStatementTexts:{},historyFollowupsStatus:`idle`,historyFollowups:[],historyFollowupsNextCursor:null,historyFollowupsLoadingMore:!1,historyFollowupsError:null,historyFollowupDetails:{},historyLocatedStatement:null,historyMeetingTab:`conclusion`,historyHighlightedStatementId:null,historySelectedRoundKey:null,historySeatFilterId:null,historyStanceFilter:`all`,historyCandidateExpanded:!1,historyReaderStatementId:null,decisionPackageOpen:!1,decisionPackageMeetingId:null,decisionPackageStatus:`idle`,decisionPackageResult:null,decisionPackageJsonText:``,decisionPackageError:null,decisionPackageViewMode:`read`,decisionPackageTocOpen:!1,decisionPackageRawSelected:!1,visualMode:`bus`,chargeEpoch:0,meetingTab:`discussion`,selectedRoundKey:null,seatFilterId:null,stanceFilter:`all`,candidateExpanded:!1,readerStatementId:null,highlightedStatementId:null,agentPickerOpen:!1,expandedSeatId:null,customRoleSeatIds:{},diagnosticsOpen:!1,integration:yr()}}function Kr(e){return e.replace(/\.(\d+)\./g,`[$1].`).replace(/\.(\d+)$/g,`[$1]`)}function qr(e,t){if(!e||e.length===0)return[];let n=Kr(t);return e.filter(e=>Kr(e.field)===n)}function Jr(e){if(!e)return[];let t=new Set;for(let n of e){let e=/^seats\[(\d+)\]\./.exec(Kr(n.field));e&&e[1]&&t.add(Number(e[1]))}return[...t]}function Yr(e,t){if(!e)return null;if(!e.fields||e.fields.length===0)return e.code===`invalid_input`||e.code===`agent_unavailable`?null:e;let n=e.fields.filter(e=>!t(Kr(e.field)));return n.length===0?null:{code:e.code,message:e.message,fields:n}}function Xr(e){if(e.maxRoundsError!==null)return!0;let t=e.savedConfiguration??Vr();return!Ur(e.draft,t)}function Zr(e,t){return e.find(e=>e.id===t)}function Qr(e){e.statementsMeetingId=null,e.statementsStatus=`idle`,e.statements=[],e.statementsNextCursor=null,e.statementsLoadingMore=!1,e.statementsError=null,e.expandedStatements={},e.statementTexts={},e.meetingHistory=null,e.followupsStatus=`idle`,e.followups=[],e.followupsNextCursor=null,e.followupsLoadingMore=!1,e.followupsError=null,e.followupDetails={},e.meetingFollowupCapability=null,e.followupTargetCapability=null,e.followupDraft=null,e.locatedStatement=null,e.highlightedStatementId=null,e.selectedRoundKey=null,e.seatFilterId=null,e.stanceFilter=`all`,e.candidateExpanded=!1,e.readerStatementId=null}function $r(e){e.decisionPackageOpen=!1,e.decisionPackageMeetingId=null,e.decisionPackageStatus=`idle`,e.decisionPackageResult=null,e.decisionPackageJsonText=``,e.decisionPackageError=null,e.decisionPackageViewMode=`read`,e.decisionPackageTocOpen=!1,e.decisionPackageRawSelected=!1}function ei(e){e.selectedHistoryMeetingId=null,e.selectedHistoryStatus=`idle`,e.selectedHistoryDetail=null,e.selectedHistoryError=null,e.historyStatementsStatus=`idle`,e.historyStatements=[],e.historyStatementsNextCursor=null,e.historyStatementsLoadingMore=!1,e.historyStatementsError=null,e.historyExpandedStatements={},e.historyStatementTexts={},e.historyFollowupsStatus=`idle`,e.historyFollowups=[],e.historyFollowupsNextCursor=null,e.historyFollowupsLoadingMore=!1,e.historyFollowupsError=null,e.historyFollowupDetails={},e.historyLocatedStatement=null,e.historyMeetingTab=`conclusion`,e.historyHighlightedStatementId=null,e.historySelectedRoundKey=null,e.historySeatFilterId=null,e.historyStanceFilter=`all`,e.historyCandidateExpanded=!1,e.historyReaderStatementId=null,$r(e)}function ti(e){e.viewMode=`current`,e.userPinnedSetup=!1,e.historyOpenedManually=!1,e.historyListStatus=`idle`,e.historyItems=[],e.historyNextCursor=null,e.historyLoadingMore=!1,e.historyListError=null,e.historyDrawerOpen=!1,ei(e)}function ni(e){switch(e){case`revision_conflict`:return`请先重新读取最新配置，再决定是否重新保存；当前本地更改已保留。`;case`project_changed`:return`当前工作区已切换，请重新读取以对齐目标项目。`;case`project_unresolved`:case`project_root_unverified`:return`请在 Orca 中打开有效项目工作区后重试。`;case`host_binding_required`:return`请在当前终端对话确认议题和成员，由原主持发起会议。`;case`host_binding_expired`:return`原主持会话关联已过期，请在原终端重新确认或发起后再刷新。`;case`host_binding_unverified`:return`原主持状态待核验，请在原终端核对后再刷新。`;case`agent_catalog_unavailable`:return`暂时无法获取 Orca 可用 Agent 列表，请点击重试加载目录。`;case`agent_unavailable`:return`部分席位使用的 Agent 当前不可用，请展开对应席位更换为可用 Agent 后再保存。`;case`budget_required`:case`budget_exhausted`:case`concurrency_limit`:case`claim_unavailable`:return`当前派发受预算或并发限制，请在原主持终端确认后再继续。`;case`discussion_not_ready`:case`discussion_mismatch`:case`materials_too_large`:return`交叉讨论前置条件或材料校验未通过，请在原主持终端核对当前轮次状态。`;case`discussion_round_limit`:return`已达本场冻结的交叉讨论轮数上限，不可继续追加轮次；请按当前分歧收口或关闭归档。`;case`host_run_pending`:return`原主持会话正在初始化首场会议，请稍后刷新查看状态。`;case`attempt_mismatch`:case`dispatch_mismatch`:case`report_unverified`:case`report_conflict`:return`部分成员回报校验异常，请在原主持终端核对原始回执。`;case`statement_not_found`:return`未找到对应发言记录，请刷新会议列表核对。`;case`active_meeting_exists`:return`当前项目已有活动会议，请刷新查看最新状态。`;case`meeting_not_closed`:return`该会议尚未正式闭会归档，请在原主持终端正式闭会后再查看完整决策包。`;case`meeting_not_found`:case`meeting_in_flight`:return`请刷新查看当前会议状态。`;case`storage_unavailable`:case`sqlite_unavailable`:return`本地存储暂时不可用，当前草稿已保留，请稍后刷新核对。`;case`receipt_pending`:case`transport_error`:return`通信结果不明，系统未自动重试写入；请先重新读取核对实际状态。`;case`contract_version_unsupported`:case`invalid_response`:return`插件返回数据与面板版本不匹配，请核对插件版本后重试。`;case`invalid_input`:return`请按标红提示修正后再保存。`;case`integration_required`:return`请先完成一次用户级安装授权以启用 Refra 通道。`;case`integration_unavailable`:return`应用级接入当前不可用，请核对上方原因后重试检查。`;default:return`请先重新读取核对状态。`}}function ri(e,t,n={}){let i=Gr(e!==null),a=e?ze(e):null,o=n.now??Date.now,s=0,c=0,l=0,u=0,d=0,f=0,p=0,m=0,h=0,g=0,_=0,v=0,y=0,b=new WeakMap;function x(e){t?.(i,e)}let S=br({state:i.integration,getClient:()=>a,now:o,notify:x,onInstalledReady:async()=>{await Promise.all([me(`event_sync`),C()])},onRemoved:e=>{++s,++c,i.saveStatus=`idle`,++u,++d,++f,++p,++m,++h,++g,++_,++v,++y,Qr(i),ti(i),i.panel=null,i.isRefreshing=!1,i.diagnosticsOpen=!1,e.state.state===`unavailable`?(i.hostStatus=`error`,i.readError={code:`integration_unavailable`,message:e.state.detail||`移除完成后应用级接入状态不可用，请重新检查。`}):(i.hostStatus=`integration`,i.readError={code:`integration_required`,message:e.state.detail||`Refra 应用级接入已停用；如需继续使用请重新授权启用。`}),x(!0)}});async function C(){if(!a){i.catalogStatus=`idle`,i.availableAgents=[],i.catalogError=null;return}let e=++l;i.catalogStatus=`loading`,i.catalogError=null,x(!0);let t=await a.listAvailableAgents();e===l&&(t.ok?(i.catalogStatus=`ready`,i.availableAgents=t.value.agents.map(e=>({id:e.id,name:e.name,default:e.default})),i.catalogError=null,x(!0)):(i.catalogStatus=`error`,i.availableAgents=[],i.catalogError=t.error,x(!0)))}async function w(e){if(!a)return;let t=++d,n=await a.readMeeting(e);t===d&&i.panel?.state===`meeting`&&i.panel.meetingId===e&&n.ok&&(i.meetingHistory=n.value,x(!0))}async function T(e,t){if(!a)return;let n=t!==void 0,r=i.statementsMeetingId===e;r||(Qr(i),i.statementsMeetingId=e);let o=++u;n?i.statementsLoadingMore=!0:i.statementsStatus===`ready`&&r||(i.statementsStatus=`loading`),i.statementsError=null,x(!0);let s=t===void 0?{meetingId:e}:{meetingId:e,after:t},c=await a.listStatements(s);if(o===u&&i.panel?.state===`meeting`&&i.panel.meetingId===e){if(i.statementsLoadingMore=!1,!c.ok)n||(i.statementsStatus=`error`),i.statementsError=c.error,x(!0);else{if(i.statementsStatus=`ready`,i.statementsError=null,i.statementsNextCursor=c.value.nextCursor,n){let e=new Set(i.statements.map(e=>e.statementId));for(let t of c.value.items)e.has(t.statementId)||(i.statements.push({...t}),e.add(t.statementId))}else i.statements=c.value.items.map(e=>({...e}));x(!0)}}}function E(e,t){if(!a||i.panel?.state!==`meeting`)return Promise.resolve();let n=i.panel.meetingId,r=t!==void 0&&t>0,o=i.statementTexts[e],s=o&&b.get(o);if(s)return s;let c={text:r&&o?o.text:``,suggestion:r&&o?o.suggestion:void 0,nextOffset:r&&o?o.nextOffset:null,loading:!0,statement:o?.statement,error:null};i.statementTexts[e]=c;let l=t===void 0?{meetingId:n,statementId:e}:{meetingId:n,statementId:e,offset:t},u=a.readStatement(l).then(t=>{if(b.delete(c),i.statementTexts[e]!==c||i.panel?.state!==`meeting`||i.panel.meetingId!==n)return;if(!t.ok){c.loading=!1,c.error=t.error,x(!0);return}let{text:a,nextOffset:o,suggestion:s,...l}=t.value;c.text=r?c.text+a:a,c.statement=l,s!==void 0&&(c.suggestion=s),c.nextOffset=o,c.loading=!1,c.error=null,x(!0)});return b.set(c,u),x(!0),u}async function D(e){if(!a)return!1;let t=e!==void 0,n=i.configProject??i.panel?.project??null,r=++f;t?i.historyLoadingMore=!0:i.historyListStatus!==`ready`&&(i.historyListStatus=`loading`),i.historyListError=null,x(!0);let o=e?{before:e}:{},s=await a.listHistory(o),c=i.configProject??i.panel?.project??null;if(r!==f||n&&c&&!Wr(n,c))return!1;if(i.historyLoadingMore=!1,!s.ok)return t||(i.historyListStatus=`error`),i.historyListError=s.error,x(!0),!1;if(i.historyListStatus=`ready`,i.historyListError=null,i.historyNextCursor=s.value.nextCursor,t){let e=new Set(i.historyItems.map(e=>e.meetingId));for(let t of s.value.items)e.has(t.meetingId)||(i.historyItems.push({...t}),e.add(t.meetingId))}else i.historyItems=s.value.items.map(e=>({...e}));return x(!0),!0}async function ee(e){if(!a)return;let t=i.configProject??i.panel?.project??null,n=++p;i.selectedHistoryStatus=`loading`,i.selectedHistoryError=null,x(!0);let r=await a.readMeeting(e),o=i.configProject??i.panel?.project??null;n!==p||i.selectedHistoryMeetingId!==e||t&&o&&!Wr(t,o)||(r.ok?(i.selectedHistoryDetail=r.value,i.selectedHistoryStatus=`ready`,i.selectedHistoryError=null,x(!0)):(i.selectedHistoryStatus=`error`,i.selectedHistoryError=r.error,x(!0)))}async function te(e,t){if(!a)return;let n=t!==void 0,r=i.configProject??i.panel?.project??null,o=++m;n?i.historyStatementsLoadingMore=!0:i.historyStatementsStatus!==`ready`&&(i.historyStatementsStatus=`loading`),i.historyStatementsError=null,x(!0);let s=t===void 0?{meetingId:e}:{meetingId:e,after:t},c=await a.listStatements(s),l=i.configProject??i.panel?.project??null;if(!(o!==m||i.selectedHistoryMeetingId!==e||r&&l&&!Wr(r,l))){if(i.historyStatementsLoadingMore=!1,!c.ok)n||(i.historyStatementsStatus=`error`),i.historyStatementsError=c.error,x(!0);else{if(i.historyStatementsStatus=`ready`,i.historyStatementsError=null,i.historyStatementsNextCursor=c.value.nextCursor,n){let e=new Set(i.historyStatements.map(e=>e.statementId));for(let t of c.value.items)e.has(t.statementId)||(i.historyStatements.push({...t}),e.add(t.statementId))}else i.historyStatements=c.value.items.map(e=>({...e}));x(!0)}}}function ne(e,t){if(!a||!i.selectedHistoryMeetingId)return Promise.resolve();let n=i.selectedHistoryMeetingId,r=t!==void 0&&t>0,o=i.historyStatementTexts[e],s=o&&b.get(o);if(s)return s;let c={text:r&&o?o.text:``,suggestion:r&&o?o.suggestion:void 0,nextOffset:r&&o?o.nextOffset:null,loading:!0,statement:o?.statement,error:null};i.historyStatementTexts[e]=c;let l=t===void 0?{meetingId:n,statementId:e}:{meetingId:n,statementId:e,offset:t},u=a.readStatement(l).then(t=>{if(b.delete(c),i.historyStatementTexts[e]!==c||i.selectedHistoryMeetingId!==n)return;if(!t.ok){c.loading=!1,c.error=t.error,x(!0);return}let{text:a,nextOffset:o,suggestion:s,...l}=t.value;c.text=r?c.text+a:a,c.statement=l,s!==void 0&&(c.suggestion=s),c.nextOffset=o,c.loading=!1,c.error=null,x(!0)});return b.set(c,u),x(!0),u}async function re(e,t=!1){let n=i.selectedHistoryMeetingId===e&&i.selectedHistoryDetail!==null;i.viewMode=`history`,i.historyDrawerOpen=t,n?i.decisionPackageOpen||O():(++p,++m,++g,++_,ei(i),i.selectedHistoryMeetingId=e,i.historyMeetingTab=`conclusion`),x(!0),await Promise.all([ee(e),te(e),le(e)]),i.selectedHistoryMeetingId===e&&await k(e,!0)}function O(){++_,i.decisionPackageMeetingId=null,i.decisionPackageStatus=`idle`,i.decisionPackageResult=null,i.decisionPackageJsonText=``,i.decisionPackageError=null,i.decisionPackageRawSelected=!1}async function ie(e){let t=i.viewMode===`history`&&i.decisionPackageOpen&&i.selectedHistoryDetail!==null&&i.selectedHistoryDetail.meetingId===e&&i.selectedHistoryDetail.closedAt!==null;t||O(),await Promise.all([ee(e),te(e),le(e),t?ae(e,{preserveViewMode:!0}):Promise.resolve()]),i.selectedHistoryMeetingId===e&&await k(e,!0)}async function ae(e,t){if(!a||i.viewMode!==`history`||i.selectedHistoryMeetingId!==e)return;let n=i.selectedHistoryDetail;if(!n||n.meetingId!==e||n.closedAt===null)return;let r=i.configProject??i.panel?.project??null,o=++_;i.decisionPackageOpen=!0,i.decisionPackageMeetingId=e,i.decisionPackageStatus=`loading`,i.decisionPackageResult=null,i.decisionPackageJsonText=``,i.decisionPackageError=null,t?.preserveViewMode||(i.decisionPackageViewMode=`read`),i.decisionPackageTocOpen=!1,i.decisionPackageRawSelected=!1,x(!0);let s=await a.readDecisionPackage(e),c=i.configProject??i.panel?.project??null;o!==_||i.selectedHistoryMeetingId!==e||r&&c&&!Wr(r,c)||(s.ok?(i.decisionPackageStatus=`ready`,i.decisionPackageResult=s.value,i.decisionPackageJsonText=JSON.stringify(s.value.package,null,2),i.decisionPackageError=null,i.decisionPackageRawSelected=!1,x(!0)):(i.decisionPackageStatus=`error`,i.decisionPackageResult=null,i.decisionPackageJsonText=``,i.decisionPackageError=s.error,i.decisionPackageRawSelected=!1,x(!0)))}async function oe(e,t,n){if(!a)return;let r=n?i.historyFollowupDetails:i.followupDetails,o=r[t];if(o?.loading||o?.detail)return;r[t]={question:o?.question,loading:!0,error:null},x(!0);let s=await a.readFollowup({meetingId:e,requestId:t});if(!(n?i.selectedHistoryMeetingId===e:i.panel?.state===`meeting`&&i.panel.meetingId===e))return;let c=n?i.historyFollowupDetails:i.followupDetails;s.ok?(c[t]={detail:s.value,question:s.value.question,loading:!1,error:null},x(!0)):(c[t]={question:c[t]?.question,loading:!1,error:s.error},x(!0))}async function se(e,t,n){let r=n?i.historyFollowupDetails:i.followupDetails,a=[...new Set(t)].filter(e=>e.length>0&&!r[e]?.detail&&!r[e]?.loading);a.length!==0&&await Promise.all(a.map(t=>oe(e,t,n)))}async function k(e,t){await se(e,(t?i.historyStatements:i.statements).filter(e=>e.kind===`followup_answer`).map(e=>e.requestId),t)}async function ce(e,t){if(!a)return;let n=t!==void 0,r=++h;n?i.followupsLoadingMore=!0:i.followupsStatus!==`ready`&&(i.followupsStatus=`loading`),i.followupsError=null,x(!0);let o=t===void 0?{meetingId:e}:{meetingId:e,after:t},s=await a.listFollowups(o);if(r===h&&i.panel?.state===`meeting`&&i.panel.meetingId===e){if(i.followupsLoadingMore=!1,!s.ok)n||(i.followupsStatus=`error`),i.followupsError=s.error,x(!0);else{if(i.followupsStatus=`ready`,i.followupsError=null,i.followupsNextCursor=s.value.nextCursor,n){let e=new Set(i.followups.map(e=>e.requestId));for(let t of s.value.items)e.has(t.requestId)||(i.followups.push({...t}),e.add(t.requestId))}else i.followups=s.value.items.map(e=>({...e}));x(!0),await se(e,s.value.items.map(e=>e.requestId),!1)}}}async function le(e,t){if(!a)return;let n=t!==void 0,r=++g;n?i.historyFollowupsLoadingMore=!0:i.historyFollowupsStatus!==`ready`&&(i.historyFollowupsStatus=`loading`),i.historyFollowupsError=null,x(!0);let o=t===void 0?{meetingId:e}:{meetingId:e,after:t},s=await a.listFollowups(o);if(r===g&&i.selectedHistoryMeetingId===e){if(i.historyFollowupsLoadingMore=!1,!s.ok)n||(i.historyFollowupsStatus=`error`),i.historyFollowupsError=s.error,x(!0);else{if(i.historyFollowupsStatus=`ready`,i.historyFollowupsError=null,i.historyFollowupsNextCursor=s.value.nextCursor,n){let e=new Set(i.historyFollowups.map(e=>e.requestId));for(let t of s.value.items)e.has(t.requestId)||(i.historyFollowups.push({...t}),e.add(t.requestId))}else i.historyFollowups=s.value.items.map(e=>({...e}));x(!0),await se(e,s.value.items.map(e=>e.requestId),!0)}}}async function ue(){if(!a||i.panel?.state!==`meeting`||i.panel.phase===`stopped`){++v,i.meetingFollowupCapability!==null&&(i.meetingFollowupCapability=null,x(!0));return}let e=i.panel,t=i.statements.find(t=>t.inputVersion===e.inputVersion),n=t?qt(e.configuration.seats,t.seatId):e.configuration.seats[0]?.seatId??``;if(!t||!n)return;let r=++v,o=await a.followupCapability({meetingId:e.meetingId,inputVersion:e.inputVersion,referenceStatementId:t.statementId,targetSeatId:n});r===v&&i.panel?.state===`meeting`&&i.panel.meetingId===e.meetingId&&i.panel.inputVersion===e.inputVersion&&(o.ok?(i.meetingFollowupCapability=o.value,x(!0)):o.error.code!==`transport_error`&&o.error.code!==`invalid_response`&&o.error.code!==`contract_version_unsupported`?(i.meetingFollowupCapability={enabled:!1,reason:o.error.code},x(!0)):i.meetingFollowupCapability=null)}async function de(){let e=i.followupDraft;if(!a||!e||i.panel?.state!==`meeting`)return;let t=i.panel;if(!Jt(e,t.project.projectId,t.meetingId,t.inputVersion)){i.followupTargetCapability={enabled:!1,reason:`input_version_stale`},x(!0);return}let n=++y,r=await a.followupCapability({meetingId:e.scope.meetingId,inputVersion:e.scope.inputVersion,referenceStatementId:e.scope.referenceStatementId,targetSeatId:e.targetSeatId});n===y&&i.followupDraft&&i.followupDraft.requestId===e.requestId&&i.followupDraft.targetSeatId===e.targetSeatId&&(r.ok?(i.followupTargetCapability=r.value,x(!0)):r.error.code!==`transport_error`&&r.error.code!==`invalid_response`&&r.error.code!==`contract_version_unsupported`&&(i.followupTargetCapability={enabled:!1,reason:r.error.code},x(!0)))}async function fe(){if(i.panel?.state!==`meeting`){++u,++d,++h,++v,++y,(i.statementsMeetingId!==null||i.statements.length>0||i.meetingHistory!==null||i.followups.length>0||i.followupDraft!==null)&&(Qr(i),x(!0));return}let e=i.panel.meetingId,t=i.panel.phase===`consensus`||i.panel.phase===`disagreement`||i.panel.phase===`stopped`||i.panel.conclusion!==void 0;t||(++d,i.meetingHistory!==null&&(i.meetingHistory=null,x(!0))),await Promise.all([T(e),ce(e),t?w(e):Promise.resolve()]),i.panel?.state===`meeting`&&i.panel.meetingId===e&&await Promise.all([k(e,!1),ue(),i.followupDraft?.open?de():Promise.resolve()])}async function pe(e,t,n){let r=i.panel;if(!r)return;let a=n===`meeting`&&r.state!==`meeting`,o=i.viewMode===`history`&&i.decisionPackageOpen;if(a&&!o&&(i.userPinnedSetup=!1,i.historyOpenedManually=!1),r.state===`meeting`){if(n!==`meeting`&&!i.historyOpenedManually&&!i.decisionPackageOpen&&i.viewMode===`history`&&(i.viewMode=`current`,i.historyDrawerOpen=!1,i.decisionPackageOpen=!1,i.decisionPackageTocOpen=!1,i.decisionPackageRawSelected=!1,x(!0)),await D(),e!==s)return;t===`manual_reload`&&(i.viewMode===`history`&&i.selectedHistoryMeetingId?await ie(i.selectedHistoryMeetingId):O());return}if(await D(),e!==s||i.panel?.state===`meeting`)return;let c=i.historyItems[0];c?a&&!i.dirty&&!(i.viewMode===`history`&&i.decisionPackageOpen)?await re(c.meetingId,!1):i.viewMode===`history`&&i.selectedHistoryMeetingId?t===`manual_reload`&&await ie(i.selectedHistoryMeetingId):(t===`manual_reload`&&O(),!i.dirty&&!i.userPinnedSetup&&i.viewMode===`current`&&await re(c.meetingId,!1)):t===`manual_reload`&&O()}async function me(e){if(!a){i.hostStatus=`no_host`,i.isRefreshing=!1,x(!0);return}let t=++s;e===`manual_reload`&&(i.decisionPackageOpen?++_:O()),e!==`event_sync`&&(++c,i.saveStatus=`idle`),e!==`initial`&&(i.hostStatus===`ready`||i.hostStatus===`integration`)?i.isRefreshing=!0:(i.hostStatus=`loading`,i.isRefreshing=!1),e!==`event_sync`&&(i.readError=null),x(!0);let n=e===`initial`||e===`manual_reload`?C():Promise.resolve(),[r,o]=await Promise.all([a.readPanel(),a.readConfiguration()]);if(t!==s){await n;return}i.isRefreshing=!1;let l=r.ok?o.ok?null:o.error:r.error;if(l){if(i.readError=l,i.decisionPackageRawSelected=!1,e===`manual_reload`&&O(),l.code===`integration_required`||l.code===`integration_unavailable`){let e=await S.syncFromBusinessFailure(l);if(t!==s){await n;return}++c,i.saveStatus=`idle`,i.hostStatus=e,x(!0),await n;return}i.hostStatus=`error`,x(!0),await n;return}if(!r.ok||!o.ok)return;let u=e===`event_sync`&&i.catalogStatus!==`ready`?C():Promise.resolve();if(!Wr(r.value.project,o.value.project)){i.hostStatus=`error`,i.decisionPackageRawSelected=!1,e===`manual_reload`&&O(),i.readError={code:`project_changed`,message:`面板状态与配置快照所属项目不一致，请重新读取。`},x(!0),await n;return}let d=i.configProject,h=i.configRevision,v=i.panel?.state??null,y=i.panel?.state===`meeting`?i.panel.meetingId:null,b=r.value.state===`meeting`?r.value.meetingId:null,w=d!==null&&Wr(d,o.value.project);d!==null&&!w&&(++c,i.saveStatus=`idle`,++f,++p,++m,++g,++_,ti(i)),i.hostStatus=`ready`,i.panel=r.value,i.readError=null,S.markBusinessReady(),y!==b&&(i.meetingTab=`discussion`,i.highlightedStatementId=null),e===`event_sync`&&i.dirty?(w&&h===o.value.revision||(i.remoteConfigNotice={revision:o.value.revision,projectChanged:!w}),x(!0),await Promise.all([n,u,fe(),pe(t,e,v)])):(i.configProject=o.value.project,i.configRevision=o.value.revision,i.savedConfiguration=o.value.configuration?Hr(o.value.configuration):null,i.draft=Hr(o.value.configuration),i.maxRoundsInput=String(o.value.configuration?.maxDiscussionRounds??3),i.maxRoundsError=null,i.dirty=!1,i.remoteConfigNotice=null,i.saveStatus=`idle`,i.saveError=null,i.customRoleSeatIds={},i.expandedSeatId&&!i.draft.seats.some(e=>e.seatId===i.expandedSeatId)&&(i.expandedSeatId=null),x(!0),await Promise.all([n,u,fe(),pe(t,e,v)]))}return{getState(){return i},async load(){await me(`initial`)},async reload(){await me(`manual_reload`)},async reloadCatalog(){await C()},async reloadStatements(){if(i.viewMode===`history`){if(i.selectedHistoryMeetingId){let e=i.selectedHistoryMeetingId;await te(e),i.selectedHistoryMeetingId===e&&await k(e,!0)}return}if(i.panel?.state!==`meeting`)return;let e=i.panel.meetingId;await T(e),i.panel?.state===`meeting`&&i.panel.meetingId===e&&await k(e,!1)},async loadMoreStatements(){if(i.viewMode===`history`){if(!i.selectedHistoryMeetingId||i.historyStatementsLoadingMore||i.historyStatementsNextCursor===null)return;let e=i.selectedHistoryMeetingId;await te(e,i.historyStatementsNextCursor),i.selectedHistoryMeetingId===e&&await k(e,!0);return}if(i.panel?.state!==`meeting`||i.statementsLoadingMore||i.statementsNextCursor===null)return;let e=i.panel.meetingId;await T(e,i.statementsNextCursor),i.panel?.state===`meeting`&&i.panel.meetingId===e&&await k(e,!1)},async toggleStatementExpanded(e){if(i.viewMode===`history`){let t=i.historyReaderStatementId===e;if(i.historyReaderStatementId=t?null:e,i.historyExpandedStatements[e]=!t,x(!0),!t){let t=i.historyStatementTexts[e];(!t||t.error&&!t.text)&&await ne(e)}return}let t=i.readerStatementId===e;if(i.readerStatementId=t?null:e,i.expandedStatements[e]=!t,x(!0),!t){let t=i.statementTexts[e];(!t||t.error&&!t.text)&&await E(e)}},async loadStatementMoreText(e){if(i.viewMode===`history`){let t=i.historyStatementTexts[e];if(!t||t.error&&!t.text){await ne(e);return}t.nextOffset!==null&&await ne(e,t.nextOffset);return}let t=i.statementTexts[e];t?t.error&&!t.text?await E(e):t.nextOffset!==null&&await E(e,t.nextOffset):await E(e)},async toggleHistory(){a&&i.hostStatus===`ready`&&(i.viewMode===`history`?(i.viewMode=`current`,i.historyDrawerOpen=!1,i.historyOpenedManually=!1,i.decisionPackageOpen=!1,i.decisionPackageTocOpen=!1,i.decisionPackageRawSelected=!1,i.panel?.state!==`meeting`&&(i.userPinnedSetup=!0),x(!0)):(i.viewMode=`history`,i.historyOpenedManually=!0,i.historyDrawerOpen=!0,x(!0),(i.historyListStatus===`idle`||i.historyListStatus===`error`)&&await D(),i.viewMode===`history`&&!i.selectedHistoryMeetingId&&i.historyItems.length>0&&await re(i.historyItems[0].meetingId,!0)))},toggleHistoryDrawer(e){let t=e===void 0?!i.historyDrawerOpen:e;i.historyDrawerOpen!==t&&(i.historyDrawerOpen=t,x(!0))},async openRecentHistory(){if(!a||i.hostStatus!==`ready`||(i.viewMode=`history`,i.historyOpenedManually=!0,i.historyDrawerOpen=!1,x(!0),i.historyItems.length===0&&await D(),i.viewMode!==`history`))return;let e=i.historyItems[0];e?await re(e.meetingId,!1):(i.historyDrawerOpen=!0,x(!0))},returnToCurrent(){i.viewMode=`current`,i.historyDrawerOpen=!1,i.historyOpenedManually=!1,i.decisionPackageOpen=!1,i.decisionPackageTocOpen=!1,i.decisionPackageRawSelected=!1,i.panel?.state!==`meeting`&&(i.userPinnedSetup=!0),x(!0)},async reloadHistoryList(){i.viewMode===`history`&&i.decisionPackageOpen&&i.selectedHistoryMeetingId&&i.selectedHistoryDetail?.meetingId===i.selectedHistoryMeetingId&&i.selectedHistoryDetail.closedAt!==null?await Promise.all([D(),ae(i.selectedHistoryMeetingId,{preserveViewMode:!0})]):(O(),await D())},async loadMoreHistory(){i.historyLoadingMore||i.historyNextCursor===null||await D(i.historyNextCursor)},async selectHistoryMeeting(e){e&&(i.historyOpenedManually=!0,await re(e,!1))},async reloadSelectedHistory(){i.selectedHistoryMeetingId&&await ie(i.selectedHistoryMeetingId)},async openDecisionPackage(){if(!a||i.viewMode!==`history`)return;let e=i.selectedHistoryMeetingId,t=i.selectedHistoryDetail;e&&t&&t.meetingId===e&&t.closedAt!==null&&(i.decisionPackageStatus===`ready`&&i.decisionPackageMeetingId===e&&i.decisionPackageResult!==null?(i.decisionPackageOpen=!0,i.decisionPackageTocOpen=!1,i.decisionPackageRawSelected=!1,x(!0)):await ae(e))},async reloadDecisionPackage(){if(!a||i.viewMode!==`history`)return;let e=i.selectedHistoryMeetingId,t=i.selectedHistoryDetail;e&&t&&t.meetingId===e&&t.closedAt!==null&&await ae(e,{preserveViewMode:!0})},closeDecisionPackage(){i.decisionPackageOpen&&(i.decisionPackageOpen=!1,i.decisionPackageTocOpen=!1,i.decisionPackageRawSelected=!1,x(!0))},toggleDecisionPackageToc(e){let t=e===void 0?!i.decisionPackageTocOpen:e;i.decisionPackageTocOpen!==t&&(i.decisionPackageTocOpen=t,x(!0))},setDecisionPackageViewMode(e){(i.decisionPackageViewMode!==e||i.decisionPackageTocOpen||i.decisionPackageRawSelected)&&(i.decisionPackageViewMode=e,i.decisionPackageTocOpen=!1,i.decisionPackageRawSelected=!1,x(!0))},setDecisionPackageRawSelected(e){i.decisionPackageRawSelected!==e&&(i.decisionPackageRawSelected=e,x(!0))},setMeetingTab(e){if(i.viewMode===`history`){if(i.historyMeetingTab===e&&i.historyReaderStatementId===null)return;i.historyMeetingTab=e,i.historyReaderStatementId=null,x(!0)}else(i.meetingTab!==e||i.readerStatementId!==null)&&(i.meetingTab=e,i.readerStatementId=null,x(!0))},setVisualMode(e){i.visualMode!==e&&(i.visualMode=e,x(!0))},replayCharge(){i.chargeEpoch+=1,x(!0)},selectRoundStep(e){let t=i.viewMode===`history`;e===`conclusion`?(t?(i.historyMeetingTab=`conclusion`,i.historyReaderStatementId=null):(i.meetingTab=`conclusion`,i.readerStatementId=null),x(!0)):(t?(i.historyMeetingTab=`discussion`,i.historySelectedRoundKey=e,i.historyStanceFilter=`all`,i.historyCandidateExpanded=!1,i.historyReaderStatementId=null):(i.meetingTab=`discussion`,i.selectedRoundKey=e,i.stanceFilter=`all`,i.candidateExpanded=!1,i.readerStatementId=null),x(!0))},toggleSeatFilter(e){i.viewMode===`history`?(i.historySeatFilterId=i.historySeatFilterId===e?null:e,i.historySeatFilterId&&i.historyMeetingTab===`conclusion`&&(i.historyMeetingTab=`discussion`),x(!0)):(i.seatFilterId=i.seatFilterId===e?null:e,i.seatFilterId&&i.meetingTab===`conclusion`&&(i.meetingTab=`discussion`),x(!0))},clearSeatFilter(){if(i.viewMode===`history`){if(i.historySeatFilterId===null)return;i.historySeatFilterId=null,x(!0)}else i.seatFilterId!==null&&(i.seatFilterId=null,x(!0))},setStanceFilter(e){if(i.viewMode===`history`){if(i.historyStanceFilter===e)return;i.historyStanceFilter=e,x(!0)}else i.stanceFilter!==e&&(i.stanceFilter=e,x(!0))},toggleCandidateExpanded(){i.viewMode===`history`?(i.historyCandidateExpanded=!i.historyCandidateExpanded,x(!0)):(i.candidateExpanded=!i.candidateExpanded,x(!0))},async openStatementReader(e,t){if(!e)return;if(i.viewMode===`history`){if(!i.selectedHistoryMeetingId)return;let n=i.historyStatements.find(t=>t.statementId===e),r=t??(n&&i.selectedHistoryDetail?_n(i.selectedHistoryDetail,i.historyStatements,n):void 0);r&&(i.historySelectedRoundKey=r,i.historyMeetingTab=`discussion`),i.historyReaderStatementId=e,i.historyExpandedStatements[e]=!0,x(!0);let a=i.historyStatementTexts[e];(!a||a.error&&!a.text)&&await ne(e);return}if(i.panel?.state!==`meeting`)return;let n=i.statements.find(t=>t.statementId===e),r=t??(n?_n(i.panel,i.statements,n):void 0);r&&(i.selectedRoundKey=r,i.meetingTab=`discussion`),i.readerStatementId=e,i.expandedStatements[e]=!0,x(!0);let a=i.statementTexts[e];(!a||a.error&&!a.text)&&await E(e)},closeStatementReader(){if(i.viewMode===`history`){if(i.historyReaderStatementId===null)return;i.historyReaderStatementId=null,x(!0)}else i.readerStatementId!==null&&(i.readerStatementId=null,x(!0))},async stepStatementReader(e){if(!Number.isInteger(e)||e===0)return;let t=i.viewMode===`history`,n=t?i.selectedHistoryDetail:i.panel?.state===`meeting`?i.panel:null,r=t?i.historyReaderStatementId:i.readerStatementId;if(!n||!r)return;let a=t?i.historyStatements:i.statements,o=a.find(e=>e.statementId===r);if(!o)return;let s=o.kind===`followup_answer`?a.filter(e=>e.kind===`followup_answer`).map(e=>e.statementId):jn(n,a,_n(n,a,o)),c=s.indexOf(r),l=c>=0?s[c+e]:void 0;if(l){if(t){i.historyReaderStatementId=l,i.historyExpandedStatements[l]=!0,x(!0);let e=i.historyStatementTexts[l];(!e||e.error&&!e.text)&&await ne(l)}else{i.readerStatementId=l,i.expandedStatements[l]=!0,x(!0);let e=i.statementTexts[l];(!e||e.error&&!e.text)&&await E(l)}}},async locateStatement(e){if(i.viewMode===`history`){if(!i.selectedHistoryMeetingId)return;let t=i.historyStatements.find(t=>t.statementId===e);i.historyMeetingTab=`discussion`,t&&i.selectedHistoryDetail&&(i.historySelectedRoundKey=_n(i.selectedHistoryDetail,i.historyStatements,t)),i.historySeatFilterId=null,i.historyStanceFilter=`all`,i.historyHighlightedStatementId=e,i.historyLocatedStatement=t?null:e,i.historyReaderStatementId=e,i.historyExpandedStatements[e]=!0,x(!0);let n=i.historyStatementTexts[e];(!n||n.loading||n.error&&!n.text)&&await ne(e);return}if(i.panel?.state!==`meeting`)return;let t=i.statements.find(t=>t.statementId===e);i.meetingTab=`discussion`,t&&(i.selectedRoundKey=_n(i.panel,i.statements,t)),i.seatFilterId=null,i.stanceFilter=`all`,i.highlightedStatementId=e,i.locatedStatement=t?null:e,i.readerStatementId=e,i.expandedStatements[e]=!0,x(!0);let n=i.statementTexts[e];(!n||n.loading||n.error&&!n.text)&&await E(e)},dismissLocatedStatement(){if(i.viewMode===`history`){if(!i.historyLocatedStatement)return;i.historyReaderStatementId===i.historyLocatedStatement&&(i.historyReaderStatementId=null),i.historyLocatedStatement=null,x(!0)}else i.locatedStatement&&(i.readerStatementId===i.locatedStatement&&(i.readerStatementId=null),i.locatedStatement=null,x(!0))},clearHighlight(){if(i.viewMode===`history`){if(i.historyHighlightedStatementId===null)return;i.historyHighlightedStatementId=null,x(!1)}else i.highlightedStatementId!==null&&(i.highlightedStatementId=null,x(!1))},async openFollowupComposer(e){if(i.viewMode!==`current`||i.panel?.state!==`meeting`||i.panel.phase===`stopped`)return;let t=i.panel,n=i.statements.find(t=>t.statementId===e)??i.statementTexts[e]?.statement;if(!n||n.inputVersion!==t.inputVersion)return;if(i.followupDraft?.submitting||i.followupDraft?.submitError?.retrySameRequest){i.followupDraft={...i.followupDraft,open:!0},x(!0);return}if(Yt(i.followupDraft)&&i.followupDraft.scope.referenceStatementId!==e){i.followupDraft={...i.followupDraft,open:!0,pendingSwitchStatementId:e},x(!0);return}if(i.followupDraft&&i.followupDraft.scope.referenceStatementId===e&&Jt(i.followupDraft,t.project.projectId,t.meetingId,t.inputVersion)){i.followupDraft={...i.followupDraft,open:!0,pendingSwitchStatementId:null},x(!0),await de();return}let r=qt(t.configuration.seats,n.seatId);i.followupTargetCapability=null,i.followupDraft=Xt({projectId:t.project.projectId,meetingId:t.meetingId,inputVersion:t.inputVersion,referenceStatementId:e},r),x(!0),await de()},async confirmSwitchFollowup(){if(i.followupDraft?.submitting||i.followupDraft?.submitError?.retrySameRequest)return;let e=i.followupDraft?.pendingSwitchStatementId;if(!e||i.panel?.state!==`meeting`)return;let t=i.panel,n=i.statements.find(t=>t.statementId===e)??i.statementTexts[e]?.statement;if(!n)return;let r=qt(t.configuration.seats,n.seatId);i.followupTargetCapability=null,i.followupDraft=Xt({projectId:t.project.projectId,meetingId:t.meetingId,inputVersion:t.inputVersion,referenceStatementId:e},r),x(!0),await de()},cancelSwitchFollowup(){i.followupDraft&&i.followupDraft.pendingSwitchStatementId&&(i.followupDraft={...i.followupDraft,pendingSwitchStatementId:null},x(!0))},collapseFollowupComposer(){i.followupDraft&&!i.followupDraft.submitting&&(Yt(i.followupDraft)?(i.followupDraft={...i.followupDraft,open:!1,pendingSwitchStatementId:null},x(!0)):(i.followupDraft=null,i.followupTargetCapability=null,x(!0)))},async resumeFollowupDraft(){i.followupDraft&&(i.followupDraft={...i.followupDraft,open:!0,pendingSwitchStatementId:null},x(!0),await de())},cancelFollowupComposer(){!i.followupDraft||i.followupDraft.submitting||i.followupDraft.submitError?.retrySameRequest||(++y,i.followupDraft=null,i.followupTargetCapability=null,x(!0))},async setFollowupTargetSeat(e){!i.followupDraft||i.followupDraft.submitting||i.followupDraft.submitError?.retrySameRequest||i.panel?.state===`meeting`&&i.panel.configuration.seats.some(t=>t.seatId===e)&&(i.followupDraft={...i.followupDraft,targetSeatId:e,submitError:null},i.followupTargetCapability=null,x(!0),await de())},setFollowupQuestion(e){!i.followupDraft||i.followupDraft.submitting||i.followupDraft.submitError?.retrySameRequest||(i.followupDraft={...i.followupDraft,question:e,submitError:null},x(!1))},async submitFollowup(){let e=i.followupDraft;if(!a||!e||e.submitting)return!1;if(i.viewMode!==`current`||i.panel?.state!==`meeting`)return i.followupDraft={...e,submitError:{code:`meeting_closed`,message:I(`meeting_closed`),retrySameRequest:!1}},x(!0),!1;let t=i.panel;if(!Jt(e,t.project.projectId,t.meetingId,t.inputVersion))return i.followupDraft={...e,submitError:{code:`input_version_stale`,message:I(`input_version_stale`),retrySameRequest:!1}},x(!0),!1;if(e.question.trim().length===0)return i.followupDraft={...e,submitError:{code:`invalid_input`,message:`请输入具体的追问内容。`,retrySameRequest:!1}},x(!0),!1;if(e.question.length>2e3)return i.followupDraft={...e,submitError:{code:`invalid_input`,message:`追问正文最多 ${r} 个字符，请精简后再提交。`,retrySameRequest:!1}},x(!0),!1;if(!e.submitError?.retrySameRequest&&i.followupTargetCapability&&!i.followupTargetCapability.enabled)return i.followupDraft={...e,submitError:{code:i.followupTargetCapability.reason,message:I(i.followupTargetCapability.reason),retrySameRequest:!1}},x(!0),!1;let n={meetingId:e.scope.meetingId,inputVersion:e.scope.inputVersion,referenceStatementId:e.scope.referenceStatementId,targetSeatId:e.targetSeatId,requestId:e.requestId,question:e.question};i.followupDraft={...e,submitting:!0,submitError:null},x(!0);let o=await a.submitFollowup(n);if(!i.followupDraft||i.followupDraft.requestId!==n.requestId)return!1;if(!o.ok){let e=o.error.code===`transport_error`||o.error.code===`receipt_pending`||o.error.code===`followup_timeout`;return i.followupDraft={...i.followupDraft,submitting:!1,submitError:{code:o.error.code,message:I(o.error.code,o.error.message),retrySameRequest:e}},x(!0),!1}return i.followupDetails[o.value.requestId]={question:n.question,loading:!1,error:null},i.followupDraft=null,i.followupTargetCapability=null,x(!0),await ce(n.meetingId),!0},async reloadFollowups(){i.viewMode===`history`?i.selectedHistoryMeetingId&&await le(i.selectedHistoryMeetingId):i.panel?.state===`meeting`&&await ce(i.panel.meetingId)},async loadMoreFollowups(){if(i.viewMode===`history`){if(!i.selectedHistoryMeetingId||i.historyFollowupsLoadingMore||i.historyFollowupsNextCursor===null)return;await le(i.selectedHistoryMeetingId,i.historyFollowupsNextCursor)}else i.panel?.state!==`meeting`||i.followupsLoadingMore||i.followupsNextCursor===null||await ce(i.panel.meetingId,i.followupsNextCursor)},async handlePanelChanged(e){if(!a||i.integration.busy===`applying`||i.integration.busy===`removing`)return;let t=i.panel?.project.projectId??i.configProject?.projectId;t&&e.projectId!==t||await me(`event_sync`)},subscribeEvents(){return a?a.subscribePanelChanged(e=>{if(i.integration.busy===`applying`||i.integration.busy===`removing`)return;let t=i.panel?.project.projectId??i.configProject?.projectId;t&&e.projectId!==t||me(`event_sync`).catch(()=>{})}):{dispose(){}}},toggleDiagnostics(){i.diagnosticsOpen=!i.diagnosticsOpen,x(!0)},toggleAgentPicker(e){let t=e===void 0?!i.agentPickerOpen:e;i.agentPickerOpen=t,x(!0)},toggleSeatEditor(e){i.expandedSeatId=i.expandedSeatId===e?null:e,x(!0)},setTopic(e){i.draft.topic=e,i.dirty=Xr(i),i.saveError=Yr(i.saveError,e=>e===`topic`),(i.saveStatus===`saved`||i.saveStatus===`error`&&!i.saveError)&&(i.saveStatus=`idle`),x(!1)},setConstraints(e){i.draft.constraints=e,i.dirty=Xr(i),i.saveError=Yr(i.saveError,e=>e===`constraints`),(i.saveStatus===`saved`||i.saveStatus===`error`&&!i.saveError)&&(i.saveStatus=`idle`),x(!1)},setMaxDiscussionRounds(e){i.maxRoundsInput=e;let t=Nt(e);t.ok?(i.draft.maxDiscussionRounds=t.value,i.maxRoundsError=null):i.maxRoundsError=t.message,i.dirty=Xr(i),i.saveError=Yr(i.saveError,e=>e===`maxDiscussionRounds`),(i.saveStatus===`saved`||i.saveStatus===`error`&&!i.saveError)&&(i.saveStatus=`idle`),x(!1)},addSeatFromAgent(e){if(i.catalogStatus!==`ready`)return null;let t=Zr(i.availableAgents,e);if(!t||i.draft.seats.length>=12)return null;let n={seatId:qe(t.id,i.draft.seats.map(e=>e.seatId)),displayName:Je(t.name,i.draft.seats.map(e=>e.displayName)),agent:t.id,role:Ve.roleText};return i.draft.seats.push(n),i.draft.seats.length>=12&&(i.agentPickerOpen=!1),i.dirty=Xr(i),i.saveError=Yr(i.saveError,e=>e===`seats`),(i.saveStatus===`saved`||i.saveStatus===`error`&&!i.saveError)&&(i.saveStatus=`idle`),x(!0),n},removeSeat(e){let t=i.draft.seats[e];t&&(i.draft.seats.splice(e,1),delete i.customRoleSeatIds[t.seatId],i.expandedSeatId===t.seatId&&(i.expandedSeatId=null),i.dirty=Xr(i),i.saveError=Yr(i.saveError,e=>e===`seats`||e.startsWith(`seats[`)),(i.saveStatus===`saved`||i.saveStatus===`error`&&!i.saveError)&&(i.saveStatus=`idle`),x(!0))},setSeatField(e,t,n){let r=i.draft.seats[e];if(!r)return;if(t===`agent`){if(!n.trim())return;r.agent=n}else r[t]=n,t===`role`&&Ue(n)===`custom`&&(i.customRoleSeatIds[r.seatId]=!0);i.dirty=Xr(i);let a=`seats[${e}].${t}`;i.saveError=Yr(i.saveError,e=>e===a),(i.saveStatus===`saved`||i.saveStatus===`error`&&!i.saveError)&&(i.saveStatus=`idle`),x(t===`agent`)},selectSeatRolePreset(e,t){let n=i.draft.seats[e];if(!n)return;if(t===`custom`){i.customRoleSeatIds[n.seatId]=!0,x(!0);return}let r=He(t);r&&(delete i.customRoleSeatIds[n.seatId],n.role=r.roleText,i.dirty=Xr(i),i.saveError=Yr(i.saveError,t=>t===`seats[${e}].role`),(i.saveStatus===`saved`||i.saveStatus===`error`&&!i.saveError)&&(i.saveStatus=`idle`),x(!0))},discardLocalEdits(){i.draft=Hr(i.savedConfiguration),i.maxRoundsInput=String(i.savedConfiguration?.maxDiscussionRounds??3),i.maxRoundsError=null,i.dirty=!1,i.agentPickerOpen=!1,i.customRoleSeatIds={},i.expandedSeatId&&!i.draft.seats.some(e=>e.seatId===i.expandedSeatId)&&(i.expandedSeatId=null),i.remoteConfigNotice=null,i.saveError=null,i.saveStatus=`idle`,x(!0)},async save(){if(!a||i.hostStatus!==`ready`||!i.configProject||i.configRevision===null||i.saveStatus===`saving`)return!1;let e=Nt(i.maxRoundsInput);if(!e.ok)return i.maxRoundsError=e.message,i.dirty=!0,i.saveStatus=`error`,i.saveError={code:`invalid_input`,message:`请按标红提示修正后再保存。`,fields:[{field:`maxDiscussionRounds`,code:`invalid`,message:e.message}]},x(!0),!1;let t={...Hr(i.draft),maxDiscussionRounds:e.value},n={project:{hostId:i.configProject.hostId,projectId:i.configProject.projectId,workspaceId:i.configProject.workspaceId},expectedRevision:i.configRevision,configuration:t},r=++c;i.saveStatus=`saving`,i.saveError=null,x(!0);let o=await a.saveConfiguration(n);if(r!==c)return!1;if(!o.ok){i.saveStatus=`error`,i.saveError=o.error;let e=Jr(o.error.fields);if(e.length>0){let t=i.draft.seats[e[0]];t&&(i.expandedSeatId=t.seatId)}return x(!0),!1}return i.configRevision=o.value.revision,i.draft.maxDiscussionRounds=e.value,i.maxRoundsInput=String(e.value),i.maxRoundsError=null,i.savedConfiguration=Hr(t),i.dirty=Xr(i),(!i.remoteConfigNotice||i.remoteConfigNotice.revision<=o.value.revision)&&(i.remoteConfigNotice=null),i.saveStatus=`saved`,i.saveError=null,x(!0),!0},async planInstallIntegration(){return await S.planInstall()},async applyInstallIntegration(){return await S.applyInstall()},async planRemoveIntegration(){return await S.planRemove()},async applyRemoveIntegration(){return await S.applyRemove()},cancelIntegrationPlan(){S.cancelPlan()},dismissIntegrationRemoval(){S.dismissRemoval()},toggleIntegrationFullPaths(){S.toggleShowFullPaths()}}}function X(e,t=``){return`<svg class="icon ${t}" aria-hidden="true"><use href="#i-${e}"/></svg>`}function ii(e,t,n=!1){let r=Ke(e);return`<span class="agent-badge${n?` is-sm`:``}" aria-hidden="true" title="${Y(t)}"><svg class="agent-icon"><use href="#${r}"/></svg></span>`}function ai(e,t){let n=qr(e,t);return n.length===0?``:n.map(e=>`<span class="field-error-msg" role="alert">${Y(e.message)}</span>`).join(``)}function oi(e,t){if(!e.diagnosticsOpen)return``;let n=[];if(e.configProject&&(n.push(`<dt>项目</dt><dd><code>${Y(e.configProject.projectId)}</code></dd>`),n.push(`<dt>工作区</dt><dd><code>${Y(e.configProject.workspaceId)}</code></dd>`)),e.configRevision!==null&&n.push(`<dt>配置版本</dt><dd><code>v${e.configRevision}</code></dd>`),e.panel){let t=e.panel.state===`unbound`?`unbound (${e.panel.reason})`:e.panel.state===`empty`?`empty (binding: ${e.panel.binding})`:`meeting (${e.panel.phase}, binding: ${e.panel.binding})`;if(n.push(`<dt>面板状态</dt><dd><code>${Y(t)}</code></dd>`),e.panel.state===`meeting`){if(n.push(`<dt>会议 ID</dt><dd><code>${Y(e.panel.meetingId)}</code></dd>`),n.push(`<dt>会议版本</dt><dd><code>input v${e.panel.inputVersion} / config v${e.panel.configurationRevision}</code></dd>`),n.push(`<dt>进度计数</dt><dd><code>dispatched=${e.panel.dispatchedCount}, answered=${e.panel.answeredCount}</code></dd>`),e.panel.configuration.maxDiscussionRounds!==void 0&&n.push(`<dt>轮数上限</dt><dd><code>maxDiscussionRounds=${e.panel.configuration.maxDiscussionRounds}</code></dd>`),e.panel.budget&&n.push(`<dt>首轮预算</dt><dd><code>reserved=${e.panel.budget.reservedCount}/${e.panel.budget.callLimit}, concurrency=${e.panel.budget.concurrencyLimit}</code></dd>`),e.panel.discussion){let t=e.panel.discussion,r=Lt(t);n.push(`<dt>交叉轮次</dt><dd><code>round=${t.roundNumber} (${Y(t.roundId)}), candidate=${Y(t.candidate.candidateId)}#r${t.candidate.revision}, budget=${t.reservedCount}/${r} (alloc=${t.allocatedCallLimit??0}, add=${t.additionalCallLimit})</code></dd>`)}if(e.panel.conclusion){let t=e.panel.conclusion;n.push(`<dt>收口结果</dt><dd><code>outcome=${t.outcome}, candidate=${Y(t.candidateId)}#r${t.candidateRevision}, statements=${t.statementIds.length}</code></dd>`)}if(e.followups.length>0||e.followupDraft){let t=e.followups.filter(Vt).length;n.push(`<dt>定向追问</dt><dd><code>total=${e.followups.length}, pending=${t}${e.followupDraft?`, draftReq=${Y(e.followupDraft.requestId)}`:``}</code></dd>`)}e.panel.seatProgress.length>0&&n.push(`<dt>席位原态</dt><dd><code>${Y(e.panel.seatProgress.map(e=>`${e.seatId}:${e.status}`).join(`, `))}</code></dd>`)}}n.push(`<dt>历史列表</dt><dd><code>${Y(e.historyListStatus)} (${e.historyItems.length}${e.historyNextCursor?`+`:``})</code></dd>`),e.viewMode===`history`&&e.selectedHistoryMeetingId&&n.push(`<dt>回看会议</dt><dd><code>${Y(e.selectedHistoryMeetingId)}${e.selectedHistoryDetail?` (${e.selectedHistoryDetail.phase}, closedAt=${String(e.selectedHistoryDetail.closedAt)})`:``}</code></dd>`),n.push(`<dt>Agent 目录</dt><dd><code>${Y(e.catalogStatus)}${e.catalogStatus===`ready`?` (${e.availableAgents.length})`:``}</code></dd>`),e.integration.status&&n.push(`<dt>应用级接入</dt><dd><code>${Y(e.integration.status.state)} (${Y(e.integration.status.mode)})</code></dd>`),n.push(`<dt>共享合同</dt><dd><code>v1</code></dd>`);let r=e.hostStatus===`ready`?zr({integration:e.integration,nowMs:t}):``;return`<section class="diagnostics-drawer" id="diagnostics-drawer" aria-label="设置与诊断信息">
    <div class="diagnostics-head">
      <span>设置与诊断</span>
      <button type="button" class="orca-icon-btn" data-action="toggle-diagnostics" aria-label="关闭设置与诊断">
        ${X(`close`)}
      </button>
    </div>
    <dl class="kv-grid">${n.join(``)}</dl>
    ${r}
  </section>`}function si(){return`<div class="plugin-state-view">
    <section class="orca-callout is-warn" role="alert">
      <div class="callout-title">${X(`alert`)}<span>请在 Orca 中打开此插件</span></div>
      <p>当前未检测到 Orca 宿主环境，无法读取项目状态与可用 Agent。</p>
    </section>
  </div>`}function ci(){return`<div class="plugin-state-view">
    <section class="orca-callout is-info" role="status" aria-live="polite">
      <div class="callout-title">${X(`refra`)}<span>正在读取 Refra 配置…</span></div>
      <p>正在连接当前工作区并加载可用 Agent。</p>
    </section>
  </div>`}function li(e,t,n){let r=ni(e.code),i=n?.integration.lastRemoval?Ir(n.integration.lastRemoval):``,a=e.code===`integration_unavailable`&&n?.integration.status?.detail&&n.integration.status.detail!==e.message?`<p class="integration-backend-detail">${Y(n.integration.status.detail)}</p>`:``;return`<div class="plugin-state-view">
    ${i}
    <section class="orca-callout is-error" role="alert">
      <div class="callout-title">${X(`alert`)}<span>读取失败</span></div>
      <p>${Y(e.message)}</p>
      ${a}
      <p class="callout-note">${Y(r)}${t?`（未保存的本地内容已保留）`:``}</p>
      <div class="callout-actions">
        <button type="button" class="orca-btn orca-btn-outline" data-action="reload">
          ${X(`refresh`)}<span>重试</span>
        </button>
      </div>
    </section>
  </div>`}function ui(e){if(!e.configProject)return``;let t=e.savedConfiguration!==null,n=e.dirty?`未保存更改`:t?`已保存`:`尚未保存`;return`<section class="workspace-strip" aria-label="当前工作区">
    <strong class="workspace-name">${Y(e.configProject.workspaceName)}</strong>
    <span class="dirty-badge ${e.dirty?`is-dirty`:``}" id="dirty-indicator">${n}</span>
  </section>`}function di(e){if(!e)return``;let t=e.projectChanged?`工作区已切换，本地草稿暂未覆盖；请重新读取以对齐当前项目。`:`配置已在外部更新，本地草稿已保留；请重新读取后再决定是否保存。`;return`<section class="orca-callout is-warn" id="remote-sync-banner" role="status">
    <div class="callout-title">${X(`alert`)}<span>配置已变更</span></div>
    <p>${Y(t)}</p>
    <div class="callout-actions">
      <button type="button" class="orca-btn orca-btn-outline" data-action="reload">
        ${X(`refresh`)}<span>重新读取</span>
      </button>
    </div>
  </section>`}function fi(e){let t=e.panel;return t?t.state===`unbound`?t.reason===`host_binding_expired`?`<section class="orca-callout is-warn" role="alert">
        <div class="callout-title">${X(`alert`)}<span>原主持会话已过期</span></div>
        <p>原终端主持会话已失效，系统不会静默沿用旧会话。请在原终端重新确认后再刷新。</p>
      </section>`:t.reason===`host_binding_unverified`?`<section class="orca-callout is-warn" role="alert">
        <div class="callout-title">${X(`alert`)}<span>原主持状态待核验</span></div>
        <p>暂时无法确认原终端主持状态，请在原终端核对后再刷新。</p>
      </section>`:`<section class="waiting-strip" role="status">
      <div class="waiting-strip-title">${X(`refra`)}<span>等待原主持发起会议</span></div>
      <p>保存配置后，在原主持对话中确认开会。</p>
    </section>`:t.state===`empty`?`<section class="waiting-strip" role="status">
      <div class="waiting-strip-title">${X(`refra`)}<span>等待原主持发起会议</span></div>
      <p>保存配置后，在原主持对话中确认开会。</p>
    </section>`:``:``}function pi(e){if(!e.agentPickerOpen)return``;if(e.catalogStatus===`loading`)return`<div class="agent-picker" id="agent-picker" role="region" aria-label="选择 Agent">
      <div class="agent-picker-head">
        <span>选择要加入会议的 Agent</span>
        <button type="button" class="orca-icon-btn" data-action="close-agent-picker" aria-label="关闭选择列表">${X(`close`)}</button>
      </div>
      <p class="picker-status-text">正在读取 Orca 可用 Agent…</p>
    </div>`;if(e.catalogStatus===`error`)return`<div class="agent-picker is-error" id="agent-picker" role="alert">
      <div class="agent-picker-head">
        <span>无法读取可用 Agent</span>
        <button type="button" class="orca-icon-btn" data-action="close-agent-picker" aria-label="关闭选择列表">${X(`close`)}</button>
      </div>
      <p class="picker-status-text">${Y(e.catalogError?.message??`暂时无法获取 Orca 可用 Agent 列表。`)}</p>
      <div class="picker-actions">
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-catalog">
          ${X(`refresh`)}<span>重试加载</span>
        </button>
      </div>
    </div>`;if(e.availableAgents.length===0)return`<div class="agent-picker" id="agent-picker" role="status">
      <div class="agent-picker-head">
        <span>选择要加入会议的 Agent</span>
        <button type="button" class="orca-icon-btn" data-action="close-agent-picker" aria-label="关闭选择列表">${X(`close`)}</button>
      </div>
      <p class="picker-status-text">当前 Orca 未提供可用 Agent，请先在 Orca 中启用或配置 Agent 后重试。</p>
      <div class="picker-actions">
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-catalog">
          ${X(`refresh`)}<span>重新检查</span>
        </button>
      </div>
    </div>`;let t=new Map;for(let n of e.draft.seats)t.set(n.agent,(t.get(n.agent)??0)+1);return`<div class="agent-picker" id="agent-picker" role="region" aria-label="选择 Agent">
    <div class="agent-picker-head">
      <span>点选可连续添加多席位（Esc 收起）</span>
      <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="close-agent-picker" aria-label="关闭选择列表">完成</button>
    </div>
    <div class="agent-picker-grid">
      ${e.availableAgents.map(e=>{let n=t.get(e.id)??0,r=n>0?`<span class="agent-count-pill" aria-label="已添加 ${n} 席">${n}</span>`:e.default?`<span class="agent-default-tag">默认</span>`:``;return`<button type="button" class="agent-option-btn" data-action="pick-agent" data-agent-id="${Y(e.id)}">
            ${ii(e.id,e.name)}
            <span class="agent-option-name">${Y(e.name)}</span>
            ${r}
          </button>`}).join(``)}
    </div>
  </div>`}function mi(e,t,n){let r=e.saveError?.fields,i=`seats[${n}].displayName`,a=`seats[${n}].agent`,o=`seats[${n}].role`,s=ai(r,i),c=ai(r,a),l=ai(r,o),u=!!(s||c||l),d=e.saveStatus===`saving`,f=e.expandedSeatId===t.seatId||u,p=Zr(e.availableAgents,t.agent),m=p?p.name:t.agent,h=e.catalogStatus===`ready`&&p===void 0,g=We(t.role),_=e.customRoleSeatIds[t.seatId]?`custom`:g.presetId,v=_===`custom`||!!l,y=t.displayName.trim()!==``&&t.displayName.trim()!==m,b=[...h||e.catalogStatus!==`ready`?[`<option value="${Y(t.agent)}" selected>${Y(m)}${h?`（当前不可用）`:``}</option>`]:[],...e.availableAgents.map(e=>`<option value="${Y(e.id)}" ${t.agent===e.id?`selected`:``}>${Y(e.name)}${e.default?` · 默认`:``}</option>`)].join(``),x=f?`<div class="seat-editor" data-seat-editor="${Y(t.seatId)}">
        <div class="seat-editor-row">
          <label class="seat-field">
            <span>席位名称</span>
            <input class="orca-input ${s?`is-invalid`:``}" type="text" data-seat-index="${n}" data-seat-field="displayName" name="${i}" value="${Y(t.displayName)}" placeholder="输入席位名称" aria-invalid="${String(!!s)}" ${d?`disabled`:``}>
            <span class="field-error-slot" data-error-for="${i}">${s}</span>
          </label>
          <label class="seat-field">
            <span>Agent</span>
            <select class="orca-select ${c?`is-invalid`:``}" data-seat-index="${n}" data-seat-field="agent" name="${a}" aria-invalid="${String(!!c)}" ${d?`disabled`:``}>
              ${b}
            </select>
            <span class="field-error-slot" data-error-for="${a}">${c}</span>
          </label>
        </div>

        <div class="seat-role-picker">
          <span class="seat-field-label">职责角色</span>
          <div class="role-chip-group" role="group" aria-label="职责预设">
            ${Be.map(e=>`<button type="button" class="role-chip ${_===e.id?`is-active`:``}" data-action="select-role-preset" data-seat-index="${n}" data-preset-id="${e.id}" aria-pressed="${String(_===e.id)}" ${d?`disabled`:``}>${Y(e.label)}</button>`).join(``)}
            <button type="button" class="role-chip ${_===`custom`?`is-active`:``}" data-action="select-role-preset" data-seat-index="${n}" data-preset-id="custom" aria-pressed="${String(_===`custom`)}" ${d?`disabled`:``}>自定义</button>
          </div>
          ${v?`<textarea class="orca-textarea seat-role-textarea ${l?`is-invalid`:``}" data-seat-index="${n}" data-seat-field="role" name="${o}" rows="2" placeholder="描述该席位的审查视角或分工职责" aria-label="自定义职责说明" aria-invalid="${String(!!l)}" ${d?`disabled`:``}>${Y(t.role)}</textarea>`:`<p class="role-preset-preview">${Y(t.role)}</p>`}
          <span class="field-error-slot" data-error-for="${o}">${l}</span>
        </div>

        <div class="seat-editor-foot">
          <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="toggle-seat-editor" data-seat-id="${Y(t.seatId)}">
            ${X(`check`)}<span>收起</span>
          </button>
        </div>
      </div>`:``;return`<div class="seat-item ${f?`is-expanded`:``} ${u?`has-error`:``}" data-seat-id="${Y(t.seatId)}" data-seat-index="${n}">
    <div class="seat-row-main">
      <button type="button" class="seat-row-trigger" data-action="toggle-seat-editor" data-seat-id="${Y(t.seatId)}" aria-label="${f?`收起席位编辑`:`编辑席位`} ${Y(t.displayName||m)}" title="${f?`收起编辑`:`点击编辑名称与角色`}" aria-expanded="${String(f)}" ${d?`disabled`:``}>
        <div class="seat-row-identity">
          ${ii(t.agent,m)}
          <div class="seat-row-text">
            <div class="seat-row-title-line">
              <span class="seat-row-name">${Y(t.displayName||m)}</span>
              <span class="seat-role-badge ${g.presetId===`custom`?`is-custom`:``}">${Y(g.badgeLabel)}</span>
              ${h?`<span class="seat-warn-badge">当前不可用</span>`:``}
            </div>
            ${y||g.previewText?`<div class="seat-row-sub">${y?`<span>${Y(m)}</span>`:``}${y&&g.previewText?`<span class="stat-sep">·</span>`:``}${g.previewText?`<span class="seat-role-snippet">${Y(g.previewText)}</span>`:``}</div>`:``}
          </div>
        </div>
        ${X(`chevron`,`seat-row-chevron ${f?`is-rotated`:``}`)}
      </button>
      <div class="seat-trash-wrap">
        <button type="button" class="orca-icon-btn is-danger" data-action="remove-seat" data-seat-index="${n}" aria-label="删除席位 ${Y(t.displayName||m)}" title="删除席位" ${d?`disabled`:``}>
          ${X(`trash`)}
        </button>
      </div>
    </div>
    ${x}
  </div>`}function hi(e){let t=e.saveError?.fields,n=ai(t,`topic`),r=ai(t,`constraints`),i=ai(t,`maxDiscussionRounds`)||(e.maxRoundsError?`<span class="field-error-msg" role="alert">${Y(e.maxRoundsError)}</span>`:``),a=ai(t,`seats`),o=e.saveStatus===`saving`,s=e.saveError?.code===`revision_conflict`||e.saveError?.code===`project_changed`||e.saveError?.code===`transport_error`||e.saveError?.code===`receipt_pending`,c=e.saveError?.code===`agent_catalog_unavailable`,l=e.saveStatus===`error`&&e.saveError?`<div class="orca-callout is-error" id="save-error-banner" role="alert">
          <div class="callout-title">${X(`alert`)}<span>保存失败</span></div>
          <p>${Y(e.saveError.message)}</p>
          <p class="callout-note">${Y(ni(e.saveError.code))}</p>
          ${s?`<div class="callout-actions">
                  <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload">
                    ${X(`refresh`)}<span>重新读取</span>
                  </button>
                </div>`:c?`<div class="callout-actions">
                    <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-catalog">
                      ${X(`refresh`)}<span>重试加载 Agent 目录</span>
                    </button>
                  </div>`:``}
        </div>`:``,u=e.catalogStatus===`error`&&!e.agentPickerOpen?`<div class="catalog-inline-alert" role="alert">
          <span>${X(`alert`)}<span>可用 Agent 目录加载失败</span></span>
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-catalog">
            ${X(`refresh`)}<span>重试</span>
          </button>
        </div>`:``,d=e.draft.seats.length===0?`<div class="empty-seats-box">
          <p>还没有会议席位，点击“添加席位”选择 Orca 可用 Agent。</p>
        </div>`:`<div class="seat-list">${e.draft.seats.map((t,n)=>mi(e,t,n)).join(``)}</div>`,f=e.draft.constraints.length>0||!!r;return`<form class="setup-form" id="config-form" novalidate>
    ${l}

    <div class="field-group">
      <label class="field-label" for="config-topic">议题</label>
      <textarea class="orca-textarea ${n?`is-invalid`:``}" id="config-topic" name="topic" rows="2" placeholder="输入本次会议要讨论的问题" aria-invalid="${String(!!n)}" ${o?`disabled`:``}>${Y(e.draft.topic)}</textarea>
      <span class="field-error-slot" data-error-for="topic">${n}</span>
    </div>

    <details class="constraints-fold" data-fold-id="setup-constraints" ${f?`open`:``}>
      <summary>
        <span class="disclosure-summary-left">${X(`chevron`,`disclosure-chevron`)}<span>补充约束</span></span>
        <span class="agent-default-tag">选填</span>
      </summary>
      <div class="field-group constraints-fold-body">
        <textarea class="orca-textarea ${r?`is-invalid`:``}" id="config-constraints" name="constraints" rows="3" placeholder="填写边界条件、技术前提或不可妥协的要求" aria-label="补充约束" aria-invalid="${String(!!r)}" ${o?`disabled`:``}>${Y(e.draft.constraints)}</textarea>
        <span class="field-error-slot" data-error-for="constraints">${r}</span>
      </div>
    </details>

    ${Rt({fieldName:`maxDiscussionRounds`,rawInputValue:e.maxRoundsInput,effectiveValue:e.maxRoundsError?null:e.draft.maxDiscussionRounds??3,errorHtml:i,disabled:o,open:!!i})}

    <div class="field-group">
      <div class="field-label-row">
        <span class="field-label">会议席位（${e.draft.seats.length}）</span>
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="toggle-agent-picker" aria-expanded="${String(e.agentPickerOpen)}" ${o||e.draft.seats.length>=12?`disabled`:``}>
          ${X(`plus`)}<span>${e.agentPickerOpen?`收起选择`:`添加席位`}</span>
        </button>
      </div>
      ${u}
      ${pi(e)}
      <span class="field-error-slot" data-error-for="seats">${a}</span>
      ${d}
    </div>

    <div class="setup-submit-row">
      <span class="setup-submit-hint">保存后在原终端发起</span>
      <div class="setup-submit-actions">
        <button type="button" class="orca-btn orca-btn-ghost" data-action="discard-edits" ${!e.dirty||o?`disabled`:``}>${X(`undo`)}<span>还原</span></button>
        <button type="submit" class="orca-btn orca-btn-solid" id="save-config-btn" ${o?`disabled`:``}>${X(`check`)}<span>${o?`保存中…`:`保存配置`}</span></button>
      </div>
    </div>
  </form>`}function gi(e,t){let n=t?.nowMs;if(e.hostStatus===`no_host`)return{phasePillText:`未连接`,phasePillClass:`status-pill is-warn`,historyActive:!1,historyDisabled:!0,refreshDisabled:!0,diagnosticsOpen:e.diagnosticsOpen,bodyHtml:oi(e)+si(),composerHtml:``,footerDotClass:`status-dot status-warn`,footerHostText:`未检测到 Orca 宿主`,footerMetaText:``};if(e.hostStatus===`loading`)return{phasePillText:`读取中`,phasePillClass:`status-pill is-working`,historyActive:!1,historyDisabled:!0,refreshDisabled:!0,diagnosticsOpen:e.diagnosticsOpen,bodyHtml:oi(e)+ci(),composerHtml:``,footerDotClass:`status-dot status-working`,footerHostText:`正在读取…`,footerMetaText:``};if(e.hostStatus===`integration`){let t=Nr(e.integration);return{phasePillText:t.pillText,phasePillClass:t.pillClass,historyActive:!1,historyDisabled:!0,refreshDisabled:e.integration.busy!==`idle`,diagnosticsOpen:e.diagnosticsOpen,bodyHtml:oi(e,n)+Rr({integration:e.integration,readError:e.readError,hasLocalDraft:e.dirty,nowMs:n}),composerHtml:``,footerDotClass:t.footerDotClass,footerHostText:t.footerHostText,footerMetaText:t.footerMetaText}}if(e.hostStatus===`error`||!e.panel||!e.configProject||e.configRevision===null){let t=e.readError??{code:`invalid_response`,message:`未能获取当前项目状态。`};return{phasePillText:`读取失败`,phasePillClass:`status-pill is-error`,historyActive:!1,historyDisabled:!0,refreshDisabled:e.integration.busy!==`idle`,diagnosticsOpen:e.diagnosticsOpen,bodyHtml:oi(e)+li(t,e.dirty,e),composerHtml:``,footerDotClass:`status-dot status-error`,footerHostText:`读取失败`,footerMetaText:``}}let r,i,a,o,s,c=e.viewMode===`history`,l=e.panel.state===`meeting`,u=c&&e.decisionPackageOpen&&e.selectedHistoryDetail!==null&&e.selectedHistoryDetail.closedAt!==null;if(c){if(u){let t=pr(e.decisionPackageResult?.package.meeting??e.selectedHistoryDetail);r=t.pillText,i=t.pillClass,s=t.footerMeta}else if(e.selectedHistoryDetail){let t=qn(e.selectedHistoryDetail);r=t.pillText,i=t.pillClass,s=t.footerMeta}else r=`历史记录`,i=`status-pill`,s=`历史会议（只读）`;let t=u&&e.decisionPackageResult?e.decisionPackageResult.package.meeting:e.selectedHistoryDetail;a=l?`status-dot status-working`:t?.conclusion?.outcome===`consensus`?`status-dot status-ok`:t?.conclusion?.outcome===`disagreement`?`status-dot status-warn`:`status-dot status-info`,o=l?`当前另有活动会议进行中`:`历史会议只读回看`}else if(e.panel.state===`unbound`)e.panel.reason===`host_binding_expired`?(r=`主持已过期`,i=`status-pill is-warn`,a=`status-dot status-warn`,o=`原主持会话已过期`,s=``):e.panel.reason===`host_binding_unverified`?(r=`待核验`,i=`status-pill is-warn`,a=`status-dot status-warn`,o=`原主持状态待核验`,s=``):(r=`未发起`,i=`status-pill`,a=`status-dot status-info`,o=`当前终端主持`,s=`在原主持对话确认后发起`);else if(e.panel.state===`empty`)r=`无会议`,i=`status-pill`,a=`status-dot status-ok`,o=`原终端主持已就绪`,s=`在原主持对话确认后发起`;else{let t=ut(e.panel.phase,e.panel.discussion?.roundNumber,e.panel.configuration.maxDiscussionRounds);r=t.pillText,i=e.panel.binding===`bound`?t.pillClass:`status-pill is-warn`,a=e.panel.binding===`bound`?e.panel.phase===`consensus`||e.panel.phase===`proposals_complete`?`status-dot status-ok`:e.panel.phase===`needs_attention`||e.panel.phase===`disagreement`?`status-dot status-warn`:e.panel.phase===`proposals_running`||e.panel.phase===`discussion_running`?`status-dot status-working`:`status-dot status-info`:`status-dot status-warn`,o=e.panel.binding===`bound`?`当前终端主持`:e.panel.binding===`expired`?`原主持会话已过期`:`原主持状态待核验`,s=t.footerMeta}let d=oi(e,n),f=u?``:ui(e),p=di(e.remoteConfigNotice),m;if(c&&u)m=_r({status:e.decisionPackageStatus,result:e.decisionPackageResult,jsonText:e.decisionPackageJsonText,error:e.decisionPackageError,viewMode:e.decisionPackageViewMode,tocOpen:e.decisionPackageTocOpen,rawSelected:e.decisionPackageRawSelected,availableAgents:e.availableAgents});else if(c){let t=e.selectedHistoryDetail!==null&&e.selectedHistoryDetail.closedAt!==null,n=Jn({hasActiveMeeting:l,hasUnsavedDraft:e.dirty,historyCount:e.historyItems.length,hasMoreHistory:e.historyNextCursor!==null,drawerOpen:e.historyDrawerOpen,closedAt:e.selectedHistoryDetail?.closedAt??null,canOpenDecisionPackage:t}),r=l?Yn():``,i=e.historyDrawerOpen||e.historyItems.length===0?Xn({status:e.historyListStatus,items:e.historyItems,nextCursor:e.historyNextCursor,loadingMore:e.historyLoadingMore,error:e.historyListError,selectedMeetingId:e.selectedHistoryMeetingId,hasActiveMeeting:l}):``,a=``;e.selectedHistoryMeetingId&&(e.selectedHistoryStatus===`loading`&&!e.selectedHistoryDetail?a=$n():e.selectedHistoryStatus===`error`&&!e.selectedHistoryDetail?a=Qn(e.selectedHistoryError??{code:`meeting_not_found`,message:`无法读取历史会议详情。`}):e.selectedHistoryDetail&&(a=Hn({panel:e.selectedHistoryDetail,isReadOnlyHistory:!0,availableAgents:e.availableAgents,statementsStatus:e.historyStatementsStatus,statements:e.historyStatements,statementsNextCursor:e.historyStatementsNextCursor,statementsLoadingMore:e.historyStatementsLoadingMore,statementsError:e.historyStatementsError,expandedStatements:e.historyExpandedStatements,statementTexts:e.historyStatementTexts,meetingHistory:e.selectedHistoryDetail,activeTab:e.historyMeetingTab,highlightedStatementId:e.historyHighlightedStatementId,followupsStatus:e.historyFollowupsStatus,followups:e.historyFollowups,followupsNextCursor:e.historyFollowupsNextCursor,followupsLoadingMore:e.historyFollowupsLoadingMore,followupsError:e.historyFollowupsError,followupDetails:e.historyFollowupDetails,locatedStatement:e.historyLocatedStatement,visualMode:e.visualMode,chargeEpoch:e.chargeEpoch,selectedRoundKey:e.historySelectedRoundKey,seatFilterId:e.historySeatFilterId,stanceFilter:e.historyStanceFilter,candidateExpanded:e.historyCandidateExpanded,readerStatementId:e.historyReaderStatementId}))),m=n+r+i+a}else if(e.panel.state===`meeting`){let t=e.dirty||e.saveStatus===`error`||e.saveStatus===`saved`;m=Hn({panel:e.panel,availableAgents:e.availableAgents,statementsStatus:e.statementsStatus,statements:e.statements,statementsNextCursor:e.statementsNextCursor,statementsLoadingMore:e.statementsLoadingMore,statementsError:e.statementsError,expandedStatements:e.expandedStatements,statementTexts:e.statementTexts,meetingHistory:e.meetingHistory,activeTab:e.meetingTab,highlightedStatementId:e.highlightedStatementId,followupsStatus:e.followupsStatus,followups:e.followups,followupsNextCursor:e.followupsNextCursor,followupsLoadingMore:e.followupsLoadingMore,followupsError:e.followupsError,followupDetails:e.followupDetails,meetingFollowupCapability:e.meetingFollowupCapability,activeComposerSourceId:e.followupDraft?.scope.referenceStatementId??null,composerOpen:!!e.followupDraft?.open,locatedStatement:e.locatedStatement,visualMode:e.visualMode,chargeEpoch:e.chargeEpoch,selectedRoundKey:e.selectedRoundKey,seatFilterId:e.seatFilterId,stanceFilter:e.stanceFilter,candidateExpanded:e.candidateExpanded,readerStatementId:e.readerStatementId})+`<details class="meeting-config-details" data-fold-id="meeting-config" ${t?`open`:``}>
        <summary><span class="disclosure-summary-left">${X(`chevron`,`disclosure-chevron`)}<span>准备配置</span></span></summary>
        ${hi(e)}
      </details>`}else m=(e.historyItems.length>0?Zn(e.historyItems[0]):``)+fi(e)+hi(e);let h=``;if(!c&&e.panel.state===`meeting`&&e.followupDraft){let t=e.panel,n=new Map(t.configuration.seats.map(e=>[e.seatId,e])),r=new Set(e.followups.filter(Vt).map(e=>e.targetSeatId)),i=t=>{if(!t)return null;let r=e.statementTexts[t],i=e.statements.find(e=>e.statementId===t),a=i??r?.statement;if(!a)return null;let o=n.get(a.seatId),s=o?Zr(e.availableAgents,o.agent)?.name??o.agent:``;return{statementId:t,authorName:o?.displayName||s||`原发言`,preview:r?.text||i?.preview||``}},a=t.configuration.seats.map(n=>{let i=Zr(e.availableAgents,n.agent)?.name??n.agent,a=t.seatProgress.find(e=>e.seatId===n.seatId)?.status,o=r.has(n.seatId)||a===`dispatched`||a===`reserved`;return{seatId:n.seatId,displayName:n.displayName||i,agentId:n.agent,agentLabel:i,role:n.role,busy:o}}),o=e.followupTargetCapability&&!e.followupTargetCapability.enabled?I(e.followupTargetCapability.reason):null;h=tn({draft:e.followupDraft,seats:a,referenceQuote:i(e.followupDraft.scope.referenceStatementId),pendingSwitchQuote:i(e.followupDraft.pendingSwitchStatementId),capabilityDisabledReason:o})}return{phasePillText:r,phasePillClass:i,historyActive:c,historyDisabled:!1,refreshDisabled:e.isRefreshing||e.saveStatus===`saving`,diagnosticsOpen:e.diagnosticsOpen,bodyHtml:d+f+p+m,composerHtml:h,footerDotClass:a,footerHostText:o,footerMetaText:e.isRefreshing?`刷新中…`:s}}function _i(e){return typeof CSS<`u`&&typeof CSS.escape==`function`?CSS.escape(e):e.replace(/["\\]/g,`\\$&`)}function vi(e){return e.replace(/\.(\d+)\./g,`[$1].`).replace(/\.(\d+)$/g,`[$1]`)}function yi(e,t){if(!e||e.length===0)return!1;let n=`seats[${t}].`;for(let t of e){let e=vi(t.field);if(e===`${n}displayName`||e===`${n}agent`||e===`${n}role`)return!0}return!1}function bi(e,t,n,r){let i=e.id!==`composer-slot`&&n.viewMode===`history`&&n.decisionPackageOpen&&n.decisionPackageStatus===`ready`&&n.decisionPackageResult!==null&&(n.decisionPackageViewMode===`raw-md`||n.decisionPackageViewMode===`raw-json`),a=JSON.stringify(i?[`decision-package-raw`,n.configProject?.hostId,n.configProject?.projectId,n.configProject?.workspaceId,n.selectedHistoryMeetingId,n.decisionPackageMeetingId,n.decisionPackageResult.package.meeting.meetingId,n.decisionPackageResult.package.readAt,n.decisionPackageViewMode]:[n.configProject?.hostId,n.configProject?.projectId,n.configProject?.workspaceId,n.viewMode,n.panel?.state===`meeting`?n.panel.meetingId:null,...e.id===`composer-slot`?[n.followupDraft?.scope,n.followupDraft?.requestId]:[]]),o=new Map([[t,e]]),s=(n,r)=>{let i=n,a=r;for(;i&&a&&i!==e&&a!==t&&i.tagName===a.tagName;)o.set(a,i),i=i.parentElement,a=a.parentElement};if(r===a){if(i){let n=e.querySelector(`#pkg-raw-textarea`),r=t.querySelector(`#pkg-raw-textarea`);n&&r&&n.tagName===`TEXTAREA`&&r.tagName===`TEXTAREA`&&n.value===r.value&&s(n,r)}for(let n of t.querySelectorAll(`#config-form, #followup-form`)){let t=e.querySelector(`#${n.id}`);if(!t)continue;let r=e=>JSON.stringify([e.tagName,e.closest(`[data-seat-id]`)?.getAttribute(`data-seat-id`),e.getAttribute(`data-seat-field`)??(e.id||e.getAttribute(`name`))]),i=new Map(Array.from(t.querySelectorAll(`input, textarea, select`),e=>[r(e),e]));s(t,n);for(let e of n.querySelectorAll(`input, textarea, select`)){let t=i.get(r(e));t&&s(t,e)}}}let c=(t,n)=>{if(t!==e){for(let e of Array.from(t.attributes))e.name===`open`&&t.tagName===`DETAILS`||n.hasAttribute(e.name)||t.removeAttribute(e.name);for(let e of n.attributes)t.getAttribute(e.name)!==e.value&&t.setAttribute(e.name,e.value)}let r=t.matches(`input, textarea, select`),i=r?n.value:void 0;if(!t.matches(`input, textarea`)){let e=Array.from(n.childNodes),r=new Set(e.map(e=>o.get(e)));for(let e of Array.from(t.childNodes))r.has(e)||t.removeChild(e);let i=t.firstChild;for(let n of e){let e=o.get(n);e?(e!==i&&t.insertBefore(e,i),c(e,n),i=e.nextSibling):t.insertBefore(n,i)}}if(r){let e=t;e.value!==i&&(e.value=i)}};return c(e,t),a}function xi(e,t,n){let r=t.viewMode===`history`?t.historyHighlightedStatementId:t.highlightedStatementId,i=r?`stmt-${r}`:null;for(let t of e.querySelectorAll(`#panel-body .is-highlighted`))t.id!==i&&t.classList.remove(`is-highlighted`);let a=e.getElementById(`dirty-indicator`);a&&(a.textContent=t.dirty?`未保存更改`:t.savedConfiguration===null?`尚未保存`:`已保存`,a.classList.toggle(`is-dirty`,t.dirty));let o=e.querySelector(`[data-action="discard-edits"]`);o&&`disabled`in o&&(o.disabled=!t.dirty||t.saveStatus===`saving`);let s=t.followupDraft;if(s){let n=s.submitting||!!s.submitError?.retrySameRequest,r=e.getElementById(`followup-question-input`);r&&(r.disabled=n||!(!t.followupTargetCapability||t.followupTargetCapability.enabled));for(let t of e.querySelectorAll(`[data-action="select-followup-target"]`))t.disabled=n}if(n){let r=_i(n),i=e.querySelector(`[data-error-for="${r}"]`);i&&(i.innerHTML=``);let a=e.querySelector(`[name="${r}"]`);if(a&&(a.classList.remove(`is-invalid`),a.setAttribute(`aria-invalid`,`false`)),n===`followupQuestion`){let n=e.getElementById(`followup-submit-btn`);if(n&&`disabled`in n){let e=t.followupDraft,r=!e?.submitError?.retrySameRequest&&t.followupTargetCapability&&!t.followupTargetCapability.enabled;n.disabled=!e||e.submitting||!!r||e.targetSeatId.length===0||e.question.trim().length===0}return}if(n===`maxDiscussionRounds`){let n=e.getElementById(`discussion-rounds-summary`),r=e.getElementById(`config-max-rounds`),a=t.maxRoundsError?null:t.draft.maxDiscussionRounds??3;n&&(n.textContent=a===null?`需修正`:`最多 ${a} 轮`,n.classList.toggle(`is-invalid`,!!t.maxRoundsError)),i&&(i.textContent=t.maxRoundsError??``,i.classList.toggle(`has-error`,!!t.maxRoundsError)),r&&(`value`in r&&r.value!==t.maxRoundsInput&&(r.value=t.maxRoundsInput),r.classList.toggle(`is-invalid`,!!t.maxRoundsError),r.setAttribute(`aria-invalid`,String(!!t.maxRoundsError)));for(let t of e.querySelectorAll(`[data-action="set-max-rounds"]`)){let e=t.getAttribute?.(`data-rounds`),n=a!==null&&e===String(a);t.classList.toggle(`is-active`,n),t.setAttribute(`aria-pressed`,String(n))}let o=t.saveStatus===`saving`,s=e.querySelector(`[data-action="step-max-rounds"][data-delta="-1"]`);s&&`disabled`in s&&(s.disabled=o||a!==null&&a<=1);let c=e.querySelector(`[data-action="step-max-rounds"][data-delta="1"]`);c&&`disabled`in c&&(c.disabled=o||a!==null&&a>=10)}let o=/^seats\[(\d+)\]\.(displayName|agent|role)$/.exec(n);if(o&&o[1]){let n=Number(o[1]),r=o[2],i=t.draft.seats[n];if(i){if(r===`displayName`){let r=e.querySelector(`[data-seat-index="${n}"] .seat-row-name`);if(r){let e=t.availableAgents.find(e=>e.id===i.agent)?.name??i.agent;r.textContent=i.displayName||e}}else if(r===`role`){let t=We(i.role),r=e.querySelector(`[data-seat-index="${n}"] .seat-role-badge`);r&&(r.textContent=t.badgeLabel,r.classList.toggle(`is-custom`,t.presetId===`custom`));let a=e.querySelector(`[data-seat-index="${n}"] .seat-role-snippet`);a&&(a.textContent=t.previewText)}let a=e.querySelector(`.seat-item[data-seat-index="${n}"]`);a&&a.classList.toggle(`has-error`,yi(t.saveError?.fields,n))}}}t.saveError||e.getElementById(`save-error-banner`)?.remove()}function Si(e){let t=e.highlightDurationMs??1800,n=0,r=!1,i;function a(){i!==void 0&&(e.scheduler.clearTimeout(i),i=void 0)}return{async locate(o){if(r||!o)return;let s=++n;if(a(),await e.locateStatement(o),r||s!==n||e.getActiveHighlightId()!==o)return;let c=e.findTargetElement(o);c&&(c.scrollIntoView({block:`nearest`}),c.focus({preventScroll:!0})),a(),i=e.scheduler.setTimeout(()=>{i=void 0,r||s!==n||e.getActiveHighlightId()===o&&e.clearHighlight()},t)},dispose(){r=!0,n+=1,a()}}}function Ci(e,t,n,r,i){let a=1-i,o=i*i,s=a*a,c=s*a,l=o*i;return{x:c*e.x+3*s*i*t.x+3*a*o*n.x+l*r.x,y:c*e.y+3*s*i*t.y+3*a*o*n.y+l*r.y}}function wi(e){switch(e){case`endorse`:return[`var(--status-ok)`,`var(--status-ok-bright)`];case`submitted`:return[`var(--status-info)`,`var(--status-info-bright)`];case`waiting`:return[`var(--status-working)`,`var(--status-working-bright)`];case`object`:case`attention`:return[`var(--status-error)`,`var(--status-error-bright)`];default:return[`var(--muted-foreground)`,`var(--muted-foreground)`]}}function Ti(e){switch(e){case`endorse`:case`object`:case`abstain`:case`submitted`:case`waiting`:case`attention`:case`pending`:return e;default:return`empty`}}function Ei(e,t=null){let n=e.querySelector(`#refra-bus-canvas`),r=e.querySelector(`#refra-bus-wires`),i=e.querySelector(`#refra-hub-core`);if(!(n instanceof HTMLElement)||!(r instanceof SVGSVGElement)||!(i instanceof HTMLElement))return;let a=n.getBoundingClientRect();if(a.width===0||a.height===0)return;r.setAttribute(`viewBox`,`0 0 ${a.width.toFixed(1)} ${a.height.toFixed(1)}`);let o=Array.from(n.querySelectorAll(`.bus-seat-node[data-seat-id]`));if(o.length===0){r.innerHTML=``;return}let s=i.getBoundingClientRect(),c=s.left-a.left,l=s.top-a.top+s.height/2,u=Math.min(20,Math.max(4,(s.height-26)/2)),d=n.querySelector(`.bus-seat-node.is-selected`),f=t??d?.dataset.seatId??null,p=[`<filter id="refra-beam-glow" x="-25%" y="-25%" width="150%" height="150%">
      <feGaussianBlur stdDeviation="1.8" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>`],m=[];o.forEach((e,t)=>{let n=e.dataset.seatId??`seat-${t}`,r=Ti(e.getAttribute(`data-wire-state`)),i=e.getBoundingClientRect(),s=o.length===1?0:t/(o.length-1)*2-1,d={x:i.right-a.left,y:i.top-a.top+i.height/2},h={x:c,y:l+s*u},g=Math.max(24,h.x-d.x),_={x:d.x+g*.54,y:d.y},v={x:h.x-g*.48,y:h.y},y=`M ${d.x.toFixed(1)} ${d.y.toFixed(1)} C ${_.x.toFixed(1)} ${_.y.toFixed(1)}, ${v.x.toFixed(1)} ${v.y.toFixed(1)}, ${h.x.toFixed(1)} ${h.y.toFixed(1)}`,b=f===n,x=!(!f||b),S=`refra-beam-grad-${t}`,[C,w]=wi(r),T=n.replace(/"/g,`&quot;`);if(p.push(`<linearGradient id="${S}" gradientUnits="userSpaceOnUse"
      x1="${d.x.toFixed(1)}" y1="${d.y.toFixed(1)}"
      x2="${h.x.toFixed(1)}" y2="${h.y.toFixed(1)}">
      <stop offset="0%" stop-color="${C}" stop-opacity="0"/>
      <stop offset="55%" stop-color="${C}" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="${w}" stop-opacity="1"/>
    </linearGradient>`),m.push(`<path class="wire-rail is-${r} ${x?`is-dim`:``}" data-wire-seat="${T}" d="${y}" />`),r===`endorse`||r===`submitted`||r===`waiting`){let e=r===`waiting`?`1.25s`:`2.15s`,n=`${t*220%1600}ms`;m.push(`<path class="wire-charge-base is-${r} ${b?`is-active`:``} ${x?`is-dim`:``}" data-wire-seat="${T}" d="${y}" pathLength="100" style="animation-delay:${t*40}ms" />`,`<path class="wire-beam ${b?`is-active`:``} ${x?`is-dim`:``}" data-wire-seat="${T}" d="${y}" pathLength="100" stroke="url(#${S})" filter="url(#refra-beam-glow)" style="--beam-dur:${e};--beam-delay:${n}" />`)}else if(r===`object`||r===`attention`){let e=Ci(d,_,v,h,.52);m.push(`<path class="wire-charge-base is-object ${b?`is-active`:``} ${x?`is-dim`:``}" data-wire-seat="${T}" d="${y}" pathLength="100" />`,`<path class="wire-beam-blocked ${x?`is-dim`:``}" data-wire-seat="${T}" d="${y}" pathLength="100" stroke="url(#${S})" filter="url(#refra-beam-glow)" style="--beam-delay:${t*180%1200}ms" />`,`<g class="wire-block-badge ${x?`is-dim`:``}" data-wire-seat="${T}" transform="translate(${e.x.toFixed(1)}, ${e.y.toFixed(1)})">
          <circle class="wire-block-ring" r="4.2" />
          <circle class="wire-block-dot" r="3" />
        </g>`)}}),r.innerHTML=`<defs>${p.join(``)}</defs>${m.join(``)}`}function Di(e,t){let n=e.querySelector(`#refra-bus-canvas`);if(!(n instanceof HTMLElement))return;let r=n.querySelector(`.bus-seat-node.is-selected`),i=t??r?.dataset.seatId??null;for(let e of n.querySelectorAll(`.bus-seat-node[data-seat-id]`)){let t=e.dataset.seatId??null;e.classList.toggle(`is-dim`,!!(i&&i!==t))}for(let e of n.querySelectorAll(`[data-wire-seat]`)){let t=e.getAttribute(`data-wire-seat`),n=!!(i&&i===t),r=!(!i||n);e.classList.toggle(`is-dim`,r),!e.classList.contains(`wire-rail`)&&!e.classList.contains(`wire-block-badge`)&&e.classList.toggle(`is-active`,n)}}function Z(e,t){let n=document.querySelector(e);if(!(n instanceof t))throw Error(`Expected element matching "${e}"`);return n}function Oi(e){document.documentElement.classList.toggle(`dark`,e===`dark`),document.documentElement.classList.toggle(`light`,e===`light`)}function ki(e){let t=document.documentElement;t.classList.contains(`dark`)||t.classList.contains(`light`)||Oi(e?typeof window.matchMedia!=`function`||window.matchMedia(`(prefers-color-scheme: dark)`).matches?`dark`:`light`:`dark`)}var Ai=`已全选，请按 ⌘C / Ctrl+C 复制`,Q;function ji(e){let t=Z(`#toast`,HTMLElement);t.textContent=e,t.classList.add(`visible`),Q!==void 0&&window.clearTimeout(Q),Q=window.setTimeout(()=>t.classList.remove(`visible`),3200)}function Mi(){let e=document.getElementById(`toast`);e instanceof HTMLElement&&e.textContent===Ai&&(e.classList.remove(`visible`),Q!==void 0&&(window.clearTimeout(Q),Q=void 0))}function Ni(e){return e===`displayName`||e===`agent`||e===`role`}function Pi(e){return e===`general`||e===`architect`||e===`engineer`||e===`reviewer`||e===`ops`||e===`custom`}function $(e){let t=document.querySelector(e);t instanceof HTMLElement&&t.focus()}function Fi(e){return e===`read`||e===`raw-md`||e===`raw-json`}function Ii(){let e=Re(window);ki(e!==null);let t=[];e?.on&&t.push(e.on(`theme`,e=>{e&&(e.colorScheme===`dark`||e.colorScheme===`light`)&&Oi(e.colorScheme)})),window.addEventListener(`pagehide`,()=>{Q!==void 0&&(window.clearTimeout(Q),Q=void 0);for(let e of t)e.dispose();t.length=0});let n=Z(`#panel-phase-pill`,HTMLElement),r=Z(`[data-action="toggle-history"]`,HTMLButtonElement),i=Z(`[data-action="reload"]`,HTMLButtonElement),a=Z(`[data-action="toggle-diagnostics"]`,HTMLButtonElement),o=Z(`#panel-body`,HTMLElement),s=Z(`#composer-slot`,HTMLElement),c=Z(`#footer-status-dot`,HTMLElement),l=Z(`#footer-host-text`,HTMLElement),u=Z(`#footer-meta-text`,HTMLElement),d,f,p=null,m=!1,h=!1,g=!1,_=null,v,y=``;t.push({dispose(){v!==void 0&&(window.clearTimeout(v),v=void 0)}});function b(e){let t=document.getElementById(e);if(t instanceof HTMLElement){t.scrollIntoView({behavior:`smooth`,block:`center`});for(let e of o.querySelectorAll(`.pkg-entry.is-locate-flash`))e.classList.remove(`is-locate-flash`);t.classList.add(`is-locate-flash`),v!==void 0&&window.clearTimeout(v),v=window.setTimeout(()=>{t.classList.remove(`is-locate-flash`),v=void 0},1600)}}function x(e){let t=o.querySelector(`.round-stepper`);if(t instanceof HTMLElement&&t.scrollWidth>t.clientWidth){let e=t.querySelector(`.step-btn[aria-current="step"]`);e instanceof HTMLElement&&(t.scrollLeft=Math.max(0,e.offsetLeft-(t.clientWidth-e.offsetWidth)/2))}let n=o.querySelector(`.matrix-scroll`);if(n instanceof HTMLElement&&n.scrollWidth>n.clientWidth){let e=n.querySelector(`.matrix-col-head.is-active`)??n.querySelector(`.matrix-col-head:last-of-type`);e instanceof HTMLElement&&(n.scrollLeft=Math.max(0,e.offsetLeft+e.offsetWidth-n.clientWidth+8))}y=e}function S(e,t){let n=()=>{t&&Ei(o,p),e!==y&&x(e)};typeof window.requestAnimationFrame==`function`?window.requestAnimationFrame(n):n()}function C(e){let t=o.scrollTop,p=new Set;for(let e of o.querySelectorAll(`details[data-fold-id][open]`)){let t=e.getAttribute(`data-fold-id`);t&&p.add(t)}let v=gi(e);n.textContent=v.phasePillText,n.className=v.phasePillClass,r.disabled=v.historyDisabled,r.setAttribute(`aria-expanded`,String(v.historyActive)),r.classList.toggle(`is-active`,v.historyActive),i.disabled=v.refreshDisabled,a.setAttribute(`aria-expanded`,String(v.diagnosticsOpen)),a.classList.toggle(`is-active`,v.diagnosticsOpen);let y=document.createElement(`div`);y.innerHTML=v.bodyHtml;let b=document.createElement(`div`);b.innerHTML=v.composerHtml,d=bi(o,y,e,d),f=bi(s,b,e,f);for(let e of p){let t=o.querySelector(`details[data-fold-id="${CSS.escape(e)}"]`);t instanceof HTMLDetailsElement&&!t.open&&(t.open=!0)}c.className=v.footerDotClass,l.textContent=v.footerHostText,u.textContent=v.footerMetaText;let x=!!(e.viewMode===`history`&&e.decisionPackageOpen&&e.selectedHistoryDetail!==null&&e.selectedHistoryDetail.closedAt!==null),C=!!(e.viewMode===`history`?e.historyReaderStatementId:e.readerStatementId);if(x&&!h?(_=t,o.scrollTop=0):!x&&h?(o.scrollTop=_??0,_=null):C&&!m?o.scrollTop=0:o.scrollTop=t,g&&!e.decisionPackageRawSelected&&Mi(),g=e.decisionPackageRawSelected,h=x,m=C,!C&&!x){let t=e.visualMode,n=e.viewMode===`history`?e.selectedHistoryMeetingId??``:e.panel?.state===`meeting`?e.panel.meetingId:``,r=e.viewMode===`history`?e.historySelectedRoundKey??e.historyMeetingTab:e.selectedRoundKey??e.meetingTab;S(`${e.viewMode}:${n}:${t}:${r}`,t===`bus`)}}function w(e,t){xi(document,e,t)}let T,E=ri(e,(e,t)=>{t?C(e):w(e,T),T=void 0});if(e&&t.push(E.subscribeEvents()),typeof ResizeObserver<`u`){let e=new ResizeObserver(()=>{E.getState().visualMode===`bus`&&Ei(o,p)});e.observe(o),t.push({dispose(){e.disconnect()}})}o.addEventListener(`pointerover`,e=>{if(!(e.target instanceof Element))return;let t=e.target.closest(`[data-hover-seat]`);if(t){let e=t.dataset.hoverSeat??null;p!==e&&(p=e,Di(o,p))}let n=e.target.closest(`[data-inspect]`);if(n){let e=o.querySelector(`#refra-matrix-inspect`);e&&(e.textContent=n.dataset.inspect??``)}}),o.addEventListener(`pointerout`,e=>{if(!(e.target instanceof Element))return;let t=e.relatedTarget instanceof Node?e.relatedTarget:null,n=e.target.closest(`[data-hover-seat]`);!n||t&&n.contains(t)||p===null||(p=null,Di(o,null));let r=e.target.closest(`[data-inspect]`);if(r&&(!t||!r.contains(t))){let e=o.querySelector(`#refra-matrix-inspect`);e&&(e.innerHTML=e.dataset.default??``)}});let D=Si({locateStatement:e=>E.locateStatement(e),getActiveHighlightId:()=>{let e=E.getState();return e.viewMode===`history`?e.historyHighlightedStatementId:e.highlightedStatementId},clearHighlight:()=>E.clearHighlight(),findTargetElement:e=>{let t=document.getElementById(`stmt-${e}`)??o.querySelector(`.located-statement-box`);return t instanceof HTMLElement?t:null},scheduler:{setTimeout:(e,t)=>window.setTimeout(e,t),clearTimeout:e=>window.clearTimeout(e)}});t.push(D),document.addEventListener(`click`,e=>{if(!(e.target instanceof Element))return;let t=e.target.closest(`button`);if(t instanceof HTMLButtonElement&&!t.disabled)switch(t.dataset.action){case`toggle-history`:E.toggleHistory();break;case`toggle-history-drawer`:E.toggleHistoryDrawer();break;case`open-recent-history`:E.openRecentHistory();break;case`return-to-current`:case`return-to-setup`:E.returnToCurrent();break;case`reload-history`:E.reloadHistoryList();break;case`load-more-history`:E.loadMoreHistory();break;case`select-history-meeting`:{let e=Number(t.dataset.historyIndex),n=Number.isInteger(e)?E.getState().historyItems[e]:void 0;n&&E.selectHistoryMeeting(n.meetingId);break}case`reload-selected-history`:E.reloadSelectedHistory();break;case`open-decision-package`:p=null,E.openDecisionPackage();break;case`close-decision-package`:E.closeDecisionPackage();break;case`reload-decision-package`:E.reloadDecisionPackage();break;case`toggle-decision-package-toc`:E.toggleDecisionPackageToc();break;case`jump-decision-package-chapter`:{let e=t.dataset.target;if(E.toggleDecisionPackageToc(!1),e){let t=document.getElementById(e);t instanceof HTMLElement&&t.scrollIntoView({behavior:`smooth`,block:`start`})}break}case`locate-decision-package-entry`:{let e=t.dataset.target;e&&b(e);break}case`set-decision-package-view`:{let e=t.dataset.mode;Fi(e)&&(E.setDecisionPackageViewMode(e),o.scrollTop=0);break}case`select-decision-package-raw`:{let e=E.getState().decisionPackageViewMode;e!==`raw-md`&&e!==`raw-json`&&E.setDecisionPackageViewMode(`raw-md`),E.setDecisionPackageRawSelected(!0);let t=document.getElementById(`pkg-raw-textarea`);t instanceof HTMLTextAreaElement&&(er(t),t.scrollIntoView({behavior:`smooth`,block:`nearest`}),ji(Ai));break}case`reload`:E.reload();break;case`reload-catalog`:E.reloadCatalog();break;case`reload-statements`:E.reloadStatements();break;case`load-more-statements`:E.loadMoreStatements();break;case`switch-meeting-tab`:{let e=t.dataset.meetingTab;(e===`discussion`||e===`conclusion`)&&(E.setMeetingTab(e),$(`#tab-${e}`));break}case`select-round-step`:{let e=t.dataset.roundKey;e&&(p=null,E.selectRoundStep(e));break}case`set-visual-mode`:{let e=t.dataset.visualMode;(e===`bus`||e===`matrix`)&&(p=null,E.setVisualMode(e));break}case`replay-charge`:E.replayCharge();break;case`toggle-seat-filter`:{let e=t.dataset.seatId;e&&E.toggleSeatFilter(e);break}case`clear-seat-filter`:E.clearSeatFilter();break;case`set-stance-filter`:{let e=t.dataset.stanceFilter;(e===`all`||e===`diverged`||e===`endorse`)&&E.setStanceFilter(e);break}case`toggle-candidate-expanded`:E.toggleCandidateExpanded();break;case`open-reader`:{let e=t.dataset.statementId,n=t.dataset.roundKey;e&&(p=null,E.openStatementReader(e,n).then(()=>{o.scrollTop=0}));break}case`close-reader`:E.closeStatementReader();break;case`step-reader`:{let e=Number(t.dataset.delta);Number.isInteger(e)&&e!==0&&E.stepStatementReader(e).then(()=>{o.scrollTop=0});break}case`locate-statement`:{let e=t.dataset.statementId;e&&D.locate(e);break}case`dismiss-located-statement`:E.dismissLocatedStatement();break;case`ask-followup`:{let e=t.dataset.statementId;e&&E.openFollowupComposer(e).then(()=>{$(`#followup-question-input`)});break}case`collapse-followup`:{let e=E.getState().followupDraft?.scope.referenceStatementId;E.collapseFollowupComposer(),document.getElementById(`followup-draft-restore`)?$(`#followup-draft-restore [data-action="resume-followup-draft"]`):e&&$(`[data-action="ask-followup"][data-statement-id="${CSS.escape(e)}"]`);break}case`cancel-followup`:{let e=E.getState().followupDraft?.scope.referenceStatementId;E.cancelFollowupComposer(),e&&$(`[data-action="ask-followup"][data-statement-id="${CSS.escape(e)}"]`);break}case`resume-followup-draft`:E.resumeFollowupDraft().then(()=>{$(`#followup-question-input`)});break;case`discard-followup-draft`:{let e=E.getState().followupDraft?.scope.referenceStatementId;E.cancelFollowupComposer(),e&&$(`[data-action="ask-followup"][data-statement-id="${CSS.escape(e)}"]`);break}case`confirm-switch-followup`:E.confirmSwitchFollowup().then(()=>{$(`#followup-question-input`)});break;case`cancel-switch-followup`:E.cancelSwitchFollowup(),$(`#followup-question-input`);break;case`reload-followups`:E.reloadFollowups();break;case`load-more-followups`:E.loadMoreFollowups();break;case`toggle-statement`:{let e=t.dataset.statementId;if(e){let t=document.getElementById(`stmt-${e}`),n=t?t.getBoundingClientRect().top:null;E.toggleStatementExpanded(e).then(()=>{let t=document.getElementById(`stmt-${e}`);if(n!==null&&t){let e=t.getBoundingClientRect().top-n;Math.abs(e)>1&&(o.scrollTop+=e)}let r=document.querySelector(`[data-action="toggle-statement"][data-statement-id="${CSS.escape(e)}"]`);r instanceof HTMLElement&&r.focus({preventScroll:!0})})}break}case`load-statement-more`:{let e=t.dataset.statementId;if(e){let t=document.getElementById(`stmt-${e}`),n=t?t.getBoundingClientRect().top:null;E.loadStatementMoreText(e).then(()=>{let t=document.getElementById(`stmt-${e}`);if(n!==null&&t){let e=t.getBoundingClientRect().top-n;Math.abs(e)>1&&(o.scrollTop+=e)}})}break}case`toggle-diagnostics`:E.toggleDiagnostics();break;case`integration-plan-install`:E.planInstallIntegration().then(e=>{$(e?`#integration-confirm-install-btn, #integration-install-plan button`:`#integration-error-banner button`)});break;case`integration-apply-install`:E.applyInstallIntegration().then(e=>{e?ji(`Refra 应用级接入已启用`):$(`#integration-error-banner button`)});break;case`integration-plan-remove`:E.planRemoveIntegration().then(e=>{$(e?`#integration-confirm-remove-btn, #integration-remove-plan button`:`#integration-remove-error button`)});break;case`integration-apply-remove`:E.applyRemoveIntegration().then(e=>{e?(ji(`已移除并停用应用级接入`),$(`#integration-removal-receipt button, #integration-enable-btn`)):$(`#integration-remove-error button`)});break;case`integration-cancel-plan`:{let e=E.getState().integration.pendingPlan?.operation===`remove`;E.cancelIntegrationPlan(),$(e?`#integration-plan-remove-btn`:`#integration-enable-btn`);break}case`integration-dismiss-removal`:E.dismissIntegrationRemoval(),$(`#integration-enable-btn`);break;case`integration-toggle-full-paths`:E.toggleIntegrationFullPaths(),$(`[data-action="integration-toggle-full-paths"]`);break;case`toggle-agent-picker`:E.toggleAgentPicker(),E.getState().agentPickerOpen&&$(`#agent-picker .agent-option-btn, #agent-picker [data-action="reload-catalog"]`);break;case`close-agent-picker`:E.toggleAgentPicker(!1),$(`[data-action="toggle-agent-picker"]`);break;case`select-followup-target`:{let e=t.dataset.seatId;e&&E.setFollowupTargetSeat(e);break}case`set-max-rounds`:{let e=t.dataset.rounds;e&&(T=`maxDiscussionRounds`,E.setMaxDiscussionRounds(e));break}case`step-max-rounds`:{let e=Number(t.dataset.delta);if(Number.isInteger(e)&&e!==0){let t=E.getState().draft.maxDiscussionRounds??3,n=Math.max(1,Math.min(10,t+e));T=`maxDiscussionRounds`,E.setMaxDiscussionRounds(String(n))}break}case`pick-agent`:{let e=t.dataset.agentId;if(e){let t=E.addSeatFromAgent(e);t&&(ji(`已添加席位：${t.displayName}`),E.getState().agentPickerOpen?$(`#agent-picker [data-agent-id="${CSS.escape(e)}"]`):$(`[data-seat-id="${CSS.escape(t.seatId)}"] [data-action="toggle-seat-editor"]`))}break}case`toggle-seat-editor`:{let e=t.dataset.seatId;if(e){let t=E.getState().expandedSeatId===e;E.toggleSeatEditor(e),$(t?`[data-seat-id="${CSS.escape(e)}"] [data-action="toggle-seat-editor"]`:`[data-seat-editor="${CSS.escape(e)}"] [data-seat-field="displayName"]`)}break}case`select-role-preset`:{let e=Number(t.dataset.seatIndex),n=t.dataset.presetId;Number.isInteger(e)&&Pi(n)&&(E.selectSeatRolePreset(e,n),n===`custom`&&$(`[data-seat-index="${e}"][data-seat-field="role"]`));break}case`remove-seat`:{let e=Number(t.dataset.seatIndex);Number.isInteger(e)&&(E.removeSeat(e),ji(`已从草稿移除席位，可点击“还原”恢复。`));break}case`discard-edits`:E.discardLocalEdits(),ji(`已还原为上次保存的配置。`)}}),document.addEventListener(`keydown`,e=>{if(e.key===`Escape`){let t=E.getState().integration.pendingPlan,n=E.getState().integration.busy;if(t&&n!==`applying`&&n!==`removing`){e.preventDefault();let n=t.operation===`remove`;E.cancelIntegrationPlan(),$(n?`#integration-plan-remove-btn`:`#integration-enable-btn`);return}if(E.getState().agentPickerOpen){e.preventDefault(),E.toggleAgentPicker(!1),$(`[data-action="toggle-agent-picker"]`);return}let r=E.getState().followupDraft;if(r?.open&&!r.submitting){e.preventDefault();let t=r.scope.referenceStatementId;E.collapseFollowupComposer(),document.getElementById(`followup-draft-restore`)?$(`#followup-draft-restore [data-action="resume-followup-draft"]`):$(`[data-action="ask-followup"][data-statement-id="${CSS.escape(t)}"]`);return}let i=E.getState();if(i.viewMode===`history`&&i.decisionPackageOpen){e.preventDefault(),i.decisionPackageTocOpen?E.toggleDecisionPackageToc(!1):i.decisionPackageViewMode===`read`?E.closeDecisionPackage():(E.setDecisionPackageViewMode(`read`),o.scrollTop=0);return}if(i.viewMode===`history`?i.historyReaderStatementId:i.readerStatementId){e.preventDefault(),E.closeStatementReader();return}}if((e.key===`ArrowLeft`||e.key===`ArrowRight`)&&!(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement||e.target instanceof HTMLSelectElement)){let t=E.getState();if(t.viewMode===`history`&&t.decisionPackageOpen)return;if(t.viewMode===`history`?t.historyReaderStatementId:t.readerStatementId){e.preventDefault(),E.stepStatementReader(e.key===`ArrowLeft`?-1:1).then(()=>{o.scrollTop=0});return}}e.key===`Enter`&&(e.metaKey||e.ctrlKey)&&e.target instanceof HTMLTextAreaElement&&e.target.id===`followup-question-input`&&(e.preventDefault(),E.submitFollowup())}),document.addEventListener(`input`,e=>{let t=e.target;if(t instanceof HTMLTextAreaElement&&t.id===`config-topic`)T=`topic`,E.setTopic(t.value);else if(t instanceof HTMLTextAreaElement&&t.id===`config-constraints`)T=`constraints`,E.setConstraints(t.value);else if(t instanceof HTMLTextAreaElement&&t.id===`followup-question-input`)T=`followupQuestion`,E.setFollowupQuestion(t.value);else if(t instanceof HTMLInputElement&&t.id===`config-max-rounds`)T=`maxDiscussionRounds`,E.setMaxDiscussionRounds(t.value);else if((t instanceof HTMLInputElement||t instanceof HTMLTextAreaElement)&&t.dataset.seatIndex!==void 0&&Ni(t.dataset.seatField)){let e=Number(t.dataset.seatIndex);Number.isInteger(e)&&(T=`seats[${e}].${t.dataset.seatField}`,E.setSeatField(e,t.dataset.seatField,t.value))}}),document.addEventListener(`change`,e=>{let t=e.target;if(t instanceof HTMLSelectElement&&t.dataset.seatIndex!==void 0&&t.dataset.seatField===`agent`){let e=Number(t.dataset.seatIndex);Number.isInteger(e)&&E.setSeatField(e,`agent`,t.value)}}),document.addEventListener(`submit`,e=>{let t=e.target;t instanceof HTMLFormElement&&(t.id===`followup-form`?(e.preventDefault(),E.submitFollowup()):t.id===`config-form`&&(e.preventDefault(),E.save().then(e=>{e?ji(`已保存`):document.getElementById(`save-error-banner`)?.scrollIntoView({block:`nearest`})})))}),C(E.getState()),e&&E.load()}Ii();