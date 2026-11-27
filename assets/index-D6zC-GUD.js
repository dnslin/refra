var e={readPanel:`refra.panel.read`,readConfiguration:`refra.configuration.read`,saveConfiguration:`refra.configuration.save`,readRuntime:`refra.runtime.read`,listAvailableAgents:`refra.agents.available`,listStatements:`refra.statements.list`,readStatement:`refra.statement.read`,readMeeting:`refra.meeting.read`,listHistory:`refra.history.list`,followupCapability:`refra.followup.capability`,submitFollowup:`refra.followup.submit`,listFollowups:`refra.followup.list`,readFollowup:`refra.followup.read`},t=`refra.panel.changed`,n={min:1,max:10},r=2e3,i={read:`refra.integration.read`,plan:`refra.integration.plan`,apply:`refra.integration.apply`,remove:`refra.integration.remove`},a=new Set([`required`,`invalid`,`too_long`,`too_few`,`too_many`,`duplicate`]),o=new Set(`invalid_input.project_unresolved.project_changed.revision_conflict.storage_unavailable.not_implemented.sqlite_unavailable.host_binding_required.host_binding_expired.host_binding_unverified.active_meeting_exists.meeting_not_found.meeting_in_flight.request_id_conflict.command_id_conflict.command_expired.protocol_invalid.receipt_pending.project_root_unverified.agent_catalog_unavailable.agent_unavailable.budget_required.budget_exhausted.concurrency_limit.claim_unavailable.attempt_mismatch.dispatch_mismatch.report_unverified.report_conflict.statement_not_found.discussion_not_ready.discussion_mismatch.materials_too_large.discussion_round_limit.host_run_pending.permission_required.followup_scope_denied.input_version_stale.meeting_closed.meeting_stopped.followup_not_found.followup_pending.followup_timeout.reminder_unavailable.member_failed.integration_required.integration_unavailable`.split(`.`)),s=new Set([`host_binding_required`,`host_binding_expired`,`host_binding_unverified`]),c=new Set([`bound`,`expired`,`unverified`]),l=new Set([`awaiting_dispatch`,`proposals_running`,`needs_attention`,`proposals_complete`,`stopped`,`discussion_running`,`consensus`,`disagreement`]),u=new Set([`waiting`,`reserved`,`dispatched`,`answered`,`failed`,`unknown`]),d=new Set([`endorse`,`object`,`abstain`]),f=new Set([`queued`,`reserved`,`dispatched`,`answered`,`unknown`,`failed`,`cancelled`]),p=new Set([`pending`,`sent`,`unknown`,`failed`]),m=new Set([`approval_required`,`disabled`,`unavailable`,`ready`]),h=new Set([`inactive`,`application`]),g=new Set([`install`,`remove`]);function _(e){return typeof e==`object`&&!!e&&!Array.isArray(e)}function v(e){return typeof e==`number`&&Number.isSafeInteger(e)&&e>=0}function y(e){return typeof e==`number`&&Number.isSafeInteger(e)&&e>=1}function b(e){return Array.isArray(e)&&e.every(e=>typeof e==`string`)}function x(e){return typeof e==`string`&&e.trim().length>0&&e.length<=4096&&!e.includes(`\0`)}function S(e){return typeof e==`string`&&e.trim().length>0&&e.length<=8192&&!e.includes(`\0`)}function C(e){if(!_(e))return{ok:!1,error:{code:`invalid_response`,message:`应用级接入状态响应格式无效。`}};let t=e.state,n=e.mode;if(typeof t!=`string`||!m.has(t)||typeof n!=`string`||!h.has(n))return{ok:!1,error:{code:`invalid_response`,message:`应用级接入状态缺少合法的 state 或 mode 字段。`}};let r=t,i=n;return r===`ready`&&i===`application`||r!==`ready`&&i===`inactive`?e.detail!==void 0&&(typeof e.detail!=`string`||e.detail.includes(`\0`)||e.detail.length>8192)?{ok:!1,error:{code:`invalid_response`,message:`应用级接入状态说明字段格式无效。`}}:{ok:!0,value:e.detail===void 0?{state:r,mode:i}:{state:r,mode:i,detail:e.detail}}:{ok:!1,error:{code:`invalid_response`,message:`应用级接入状态与运行模式不一致，已拒绝使用。`}}}function ee(e,t){if(!_(e))return{ok:!1,error:{code:`invalid_response`,message:`安装计划响应格式无效，无法预览或确认。`}};if(typeof e.planId!=`string`||e.planId.trim().length===0||e.planId.length>128||e.planId.includes(`\0`))return{ok:!1,error:{code:`invalid_response`,message:`安装计划缺少有效的 planId，无法确认。`}};if(typeof e.operation!=`string`||!g.has(e.operation)||t!==void 0&&e.operation!==t)return{ok:!1,error:{code:`invalid_response`,message:`安装计划操作类型与请求不匹配，已拒绝展示。`}};if(typeof e.expiresAt!=`number`||!Number.isFinite(e.expiresAt)||e.expiresAt<=0)return{ok:!1,error:{code:`invalid_response`,message:`安装计划缺少有效的过期时间，无法确认。`}};if(typeof e.scope!=`string`||e.scope.trim().length===0||e.scope.length>256||e.scope.includes(`\0`))return{ok:!1,error:{code:`invalid_response`,message:`安装计划缺少有效的作用范围说明。`}};if(!Array.isArray(e.directories)||e.directories.length===0||!e.directories.every(x))return{ok:!1,error:{code:`invalid_response`,message:`安装计划目录清单无效，已拒绝展示。`}};if(!Array.isArray(e.files)||!e.files.every(e=>_(e)&&x(e.path)&&(e.action===`create`||e.action===`update`)))return{ok:!1,error:{code:`invalid_response`,message:`安装计划文件变更清单无效，已拒绝展示。`}};if(!Array.isArray(e.conflicts)||!e.conflicts.every(S))return{ok:!1,error:{code:`invalid_response`,message:`安装计划冲突清单格式无效。`}};if(!_(e.resources)||!x(e.resources.node)||!x(e.resources.cli)||!x(e.resources.client)||!x(e.resources.launcher))return{ok:!1,error:{code:`invalid_response`,message:`安装计划运行时资源路径无效，已拒绝展示。`}};let n=e.files.map(e=>({path:e.path,action:e.action}));return{ok:!0,value:{planId:e.planId,operation:e.operation,expiresAt:e.expiresAt,scope:e.scope,directories:[...e.directories],files:n,conflicts:[...e.conflicts],resources:{node:e.resources.node,cli:e.resources.cli,client:e.resources.client,launcher:e.resources.launcher}}}}function te(e){if(!_(e))return{ok:!1,error:{code:`invalid_response`,message:`移除结果响应格式无效，请重新检查状态。`}};if(!Array.isArray(e.removed)||!e.removed.every(x)||!Array.isArray(e.preserved)||!e.preserved.every(x))return{ok:!1,error:{code:`invalid_response`,message:`移除结果的已清理/已保留路径清单格式无效。`}};if(!Array.isArray(e.issues)||!e.issues.every(e=>_(e)&&x(e.path)&&S(e.message)))return{ok:!1,error:{code:`invalid_response`,message:`移除结果的异常清单格式无效。`}};let t=C(e.state);if(!t.ok)return t;let n=e.issues.map(e=>({path:e.path,message:e.message}));return{ok:!0,value:{removed:[...e.removed],preserved:[...e.preserved],issues:n,state:t.value}}}function w(e){return typeof e==`string`&&e.trim().length>0}function ne(e){return typeof e==`string`&&c.has(e)}function T(e){return typeof e==`string`&&l.has(e)}function re(e){return typeof e==`string`&&u.has(e)}function E(e){return typeof e==`string`&&d.has(e)}function ie(e){return _(e)&&typeof e.hostId==`string`&&typeof e.projectId==`string`&&typeof e.workspaceId==`string`}function ae(e){return _(e)&&typeof e.workspaceName==`string`&&ie(e)}function D(e){return _(e)&&w(e.id)&&typeof e.name==`string`&&typeof e.default==`boolean`}function oe(e){return _(e)&&Array.isArray(e.agents)&&e.agents.every(D)}function O(e){return _(e)&&typeof e.seatId==`string`&&typeof e.displayName==`string`&&w(e.agent)&&typeof e.role==`string`}function se(e){return e===void 0||typeof e==`number`&&Number.isSafeInteger(e)&&e>=n.min&&e<=n.max}function k(e){return _(e)&&typeof e.topic==`string`&&typeof e.constraints==`string`&&Array.isArray(e.seats)&&e.seats.every(O)&&se(e.maxDiscussionRounds)}function ce(e){return e===null||_(e)&&v(e.callLimit)&&v(e.concurrencyLimit)&&v(e.reservedCount)}function le(e){return _(e)&&typeof e.seatId==`string`&&re(e.status)}function A(e){return _(e)&&typeof e.roundId==`string`&&y(e.roundNumber)&&v(e.additionalCallLimit)&&(e.allocatedCallLimit===void 0||v(e.allocatedCallLimit))&&v(e.concurrencyLimit)&&v(e.reservedCount)&&_(e.candidate)&&typeof e.candidate.candidateId==`string`&&y(e.candidate.revision)&&v(e.candidate.inputVersion)&&typeof e.candidate.text==`string`&&b(e.candidate.sourceStatementIds)}function ue(e){return _(e)&&typeof e.roundId==`string`&&typeof e.candidateId==`string`&&y(e.candidateRevision)&&v(e.inputVersion)&&(e.outcome===`consensus`||e.outcome===`disagreement`)&&b(e.statementIds)}function de(e){return typeof e.meetingId==`string`&&v(e.inputVersion)&&typeof e.topic==`string`&&T(e.phase)&&v(e.dispatchedCount)&&v(e.answeredCount)&&ce(e.budget)&&Array.isArray(e.seatProgress)&&e.seatProgress.every(le)&&v(e.configurationRevision)&&k(e.configuration)&&(e.discussion===void 0||A(e.discussion))&&(e.conclusion===void 0||ue(e.conclusion))}function fe(e){return _(e)&&de(e)&&(e.closedAt===null||typeof e.closedAt==`number`&&Number.isFinite(e.closedAt))&&(e.hostSummary===void 0||typeof e.hostSummary==`string`)}function pe(e){return _(e)&&typeof e.closedAt==`number`&&Number.isFinite(e.closedAt)&&typeof e.meetingId==`string`&&e.meetingId.length>0}function me(e){if(!_(e)||!pe(e))return!1;let t=e;return typeof t.topic==`string`&&v(t.seatCount)&&(t.outcome===null||t.outcome===`consensus`||t.outcome===`disagreement`)}function he(e){return _(e)&&Array.isArray(e.items)&&e.items.every(me)&&(e.nextCursor===null||pe(e.nextCursor))}function ge(e){return!_(e)||!ae(e.project)||!v(e.revision)?!1:e.state===`unbound`?typeof e.reason==`string`&&s.has(e.reason):e.state===`empty`?e.binding===`bound`:e.state===`meeting`&&ne(e.binding)&&de(e)}function _e(e){return _(e)&&typeof e.roundId==`string`&&typeof e.candidateId==`string`&&y(e.candidateRevision)}function ve(e){return typeof e==`string`&&f.has(e)}function ye(e){return typeof e==`string`&&p.has(e)}function be(e){return _(e)&&typeof e.meetingId==`string`&&v(e.inputVersion)&&typeof e.referenceStatementId==`string`&&typeof e.targetSeatId==`string`&&typeof e.requestId==`string`&&ve(e.phase)&&typeof e.createdAt==`number`&&Number.isFinite(e.createdAt)&&ye(e.reminder)&&(e.reason===void 0||Me(e.reason))&&(e.answerStatementId===void 0||typeof e.answerStatementId==`string`)}function xe(e){return be(e)&&typeof e.question==`string`}function Se(e){return _(e)&&Array.isArray(e.items)&&e.items.every(be)&&(e.nextCursor===null||v(e.nextCursor))}function Ce(e){return _(e)&&typeof e.requestId==`string`&&ve(e.phase)}function we(e){return!_(e)||typeof e.enabled!=`boolean`?!1:e.enabled===!0||Me(e.reason)}function Te(e){return typeof e.statementId!=`string`||typeof e.seatId!=`string`||!v(e.inputVersion)?!1:e.kind===`proposal`?!0:e.kind===`discussion`?E(e.stance)&&typeof e.roundId==`string`&&typeof e.candidateId==`string`&&y(e.candidateRevision):e.kind===`followup_answer`&&typeof e.requestId==`string`&&typeof e.referenceStatementId==`string`&&(e.candidate===void 0||_e(e.candidate))}function Ee(e){return _(e)&&Te(e)&&typeof e.preview==`string`}function De(e){return _(e)&&Array.isArray(e.items)&&e.items.every(Ee)&&(e.nextCursor===null||v(e.nextCursor))}function Oe(e){return _(e)&&Te(e)&&typeof e.text==`string`&&(e.nextOffset===null||v(e.nextOffset))&&(e.suggestion===void 0||typeof e.suggestion==`string`)}function ke(e){return _(e)&&ae(e.project)&&v(e.revision)&&(e.configuration===null||k(e.configuration))}function Ae(e){return _(e)&&ie(e.project)&&v(e.revision)}function je(e){return _(e)&&typeof e.field==`string`&&typeof e.code==`string`&&a.has(e.code)&&typeof e.message==`string`}function Me(e){return typeof e==`string`&&o.has(e)}function Ne(e){return _(e)&&typeof e.projectId==`string`&&e.projectId.length>0}function Pe(e){if(!_(e))return null;let t=e.orca;if(!_(t))return null;let n=t.plugin;return!_(n)||typeof n.request!=`function`?null:t}function j(e,t){if(!_(e))return{ok:!1,error:{code:`invalid_response`,message:`插件服务返回了无法解析的响应。`}};if(e.contractVersion!==1)return{ok:!1,error:{code:`contract_version_unsupported`,message:`插件接口版本不兼容（期望 v1，实际 ${String(e.contractVersion)}）。`}};if(e.ok===!0)return t(e.value)?{ok:!0,value:e.value}:{ok:!1,error:{code:`invalid_response`,message:`插件返回数据格式不符合预期，已停止加载。`}};if(e.ok===!1&&_(e.error)){let t=Me(e.error.code)?e.error.code:`invalid_response`,n=typeof e.error.message==`string`&&e.error.message.length>0?e.error.message:`请求失败（${String(e.error.code??`unknown`)}）`,r=Array.isArray(e.error.fields)&&e.error.fields.every(je)?e.error.fields:void 0;return{ok:!1,error:r?{code:t,message:n,fields:r}:{code:t,message:n}}}return{ok:!1,error:{code:`invalid_response`,message:`插件响应缺少有效状态字段。`}}}function M(e){if(e instanceof Error){let t=_(e)&&typeof e.code==`string`?e.code:``;return{code:`transport_error`,message:(t?`${e.message}（${t}）`:e.message)||`与插件后台通信失败或结果不明。`}}return{code:`transport_error`,message:typeof e==`string`&&e.length>0?e:`与插件后台通信失败或结果不明。`}}function Fe(n){return{async readIntegration(){try{return C(await n.plugin.request(i.read))}catch(e){return{ok:!1,error:M(e)}}},async planIntegration(e){if(e!==`install`&&e!==`remove`)return{ok:!1,error:{code:`invalid_input`,message:`安装计划操作类型无效。`}};try{let t={operation:e};return ee(await n.plugin.request(i.plan,t),e)}catch(e){return{ok:!1,error:M(e)}}},async applyIntegration(e){if(typeof e!=`string`||e.trim().length===0||e.length>128)return{ok:!1,error:{code:`invalid_input`,message:`缺少有效的安装计划标识。`}};try{let t={planId:e};return C(await n.plugin.request(i.apply,t))}catch(e){return{ok:!1,error:M(e)}}},async removeIntegration(e){if(typeof e!=`string`||e.trim().length===0||e.length>128)return{ok:!1,error:{code:`invalid_input`,message:`缺少有效的移除计划标识。`}};try{let t={planId:e};return te(await n.plugin.request(i.remove,t))}catch(e){return{ok:!1,error:M(e)}}},async readPanel(){try{return j(await n.plugin.request(e.readPanel),ge)}catch(e){return{ok:!1,error:M(e)}}},async readConfiguration(){try{return j(await n.plugin.request(e.readConfiguration),ke)}catch(e){return{ok:!1,error:M(e)}}},async saveConfiguration(t){try{return j(await n.plugin.request(e.saveConfiguration,t),Ae)}catch(e){return{ok:!1,error:M(e)}}},async listAvailableAgents(){try{return j(await n.plugin.request(e.listAvailableAgents),oe)}catch(e){return{ok:!1,error:M(e)}}},async listStatements(t){try{return j(await n.plugin.request(e.listStatements,t),De)}catch(e){return{ok:!1,error:M(e)}}},async readStatement(t){try{return j(await n.plugin.request(e.readStatement,t),Oe)}catch(e){return{ok:!1,error:M(e)}}},async readMeeting(t,r){try{let i=r?{meetingId:t,roundId:r}:{meetingId:t};return j(await n.plugin.request(e.readMeeting,i),fe)}catch(e){return{ok:!1,error:M(e)}}},async listHistory(t={}){try{return j(await n.plugin.request(e.listHistory,t),he)}catch(e){return{ok:!1,error:M(e)}}},async followupCapability(t){try{return j(await n.plugin.request(e.followupCapability,t),we)}catch(e){return{ok:!1,error:M(e)}}},async submitFollowup(t){try{return j(await n.plugin.request(e.submitFollowup,t),Ce)}catch(e){return{ok:!1,error:M(e)}}},async listFollowups(t){try{return j(await n.plugin.request(e.listFollowups,t),Se)}catch(e){return{ok:!1,error:M(e)}}},async readFollowup(t){try{return j(await n.plugin.request(e.readFollowup,t),xe)}catch(e){return{ok:!1,error:M(e)}}},subscribePanelChanged(e){return typeof n.plugin.on==`function`?n.plugin.on(t,t=>{Ne(t)&&e(t)}):{dispose(){}}}}}var Ie=[{id:`general`,label:`综合分析`,roleText:`综合分析：权衡整体方案、关键取舍与落地路径。`},{id:`architect`,label:`架构设计`,roleText:`架构设计：关注系统边界、模块职责与长期可演进性。`},{id:`engineer`,label:`工程实现`,roleText:`工程实现：评估实现复杂度、代码改动、测试与交付成本。`},{id:`reviewer`,label:`风险/反方评审`,roleText:`风险与反方评审：主动质疑前提假设，找出边界漏洞与失败模式。`},{id:`ops`,label:`运维可靠性`,roleText:`运维可靠性：关注故障恢复、并发一致性、可观测性与上线回滚。`}],Le=Ie[0];function Re(e){return Ie.find(t=>t.id===e)}function ze(e){if(!e)return`custom`;for(let t of Ie)if(e===t.roleText||e===t.label)return t.id;return`custom`}function Be(e){let t=ze(e);if(t!==`custom`)return{presetId:t,badgeLabel:Re(t).label,previewText:``};let n=e.replace(/\s+/g,` `).trim();return{presetId:`custom`,badgeLabel:n?`自定义`:`未设角色`,previewText:n.length>26?`${n.slice(0,26)}…`:n}}var Ve={claude:`i-agent-claude`,codex:`i-agent-codex`,omp:`i-agent-omp`,antigravity:`i-agent-antigravity`};function He(e){return Ve[e.trim().toLowerCase()]??`i-agent-generic`}function Ue(e,t){let n=new Set(t),r=e.trim().toLowerCase().replace(/[^a-z0-9_-]+/g,`-`).replace(/^-+|-+$/g,``).slice(0,40)||`seat`,i=1;for(;n.has(`${r}-${i}`);)i+=1;return`${r}-${i}`}function We(e,t){let n=e.trim()||`新席位`,r=new Set;for(let e of t)r.add(e.trim());if(!r.has(n))return n;let i=2;for(;r.has(`${n} ${i}`);)i+=1;return`${n} ${i}`}var Ge={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function N(e){return e.replace(/[&<>"']/g,e=>Ge[e]??e)}function Ke(e,t=``){return`<svg class="icon ${t}" aria-hidden="true"><use href="#i-${e}"/></svg>`}function qe(e,t){let n=He(e);return`<span class="agent-badge" aria-hidden="true" title="${N(t)}"><svg class="agent-icon"><use href="#${n}"/></svg></span>`}function Je(e){switch(e){case`answered`:return{kind:`submitted`,text:`已提交`};case`reserved`:case`dispatched`:return{kind:`waiting`,text:`等待回报`};case`failed`:case`unknown`:return{kind:`attention`,text:`需要处理`};default:return{kind:`undispatched`,text:`未派发`}}}function Ye(e){switch(e){case`endorse`:return{badgeClass:`is-ok`,label:`认可`};case`object`:return{badgeClass:`is-error`,label:`反对`};default:return{badgeClass:`is-muted`,label:`弃权`}}}function Xe(e,t,n){let r=typeof n==`number`&&Number.isSafeInteger(n)&&n>=1;switch(e){case`proposals_running`:return{pillText:`首轮提案中`,pillClass:`status-pill is-working`,footerMeta:`首轮独立提案进行中`};case`proposals_complete`:return{pillText:`首轮已收齐`,pillClass:`status-pill is-ok`,footerMeta:`待进入交叉讨论`};case`discussion_running`:{let e=t?r?`${t}/${n}`:`${t}`:``;return{pillText:e?`交叉第 ${e} 轮`:`交叉讨论中`,pillClass:`status-pill is-working`,footerMeta:e?`交叉讨论第 ${e} 轮进行中`:`交叉讨论进行中`}}case`consensus`:return{pillText:`已达成共识`,pillClass:`status-pill is-ok`,footerMeta:`全体在场成员已认可`};case`disagreement`:return{pillText:`存在分歧`,pillClass:`status-pill is-warn`,footerMeta:`未达成全员共识`};case`needs_attention`:return{pillText:`需要处理`,pillClass:`status-pill is-warn`,footerMeta:`部分席位待原主持核对`};case`stopped`:return{pillText:`已停止`,pillClass:`status-pill`,footerMeta:`会议已停止（只读）`};default:return{pillText:`待派发`,pillClass:`status-pill`,footerMeta:`成员尚未派发`}}}function Ze(e,t){if(t<=0)return{preview:``,truncated:e.length>0};if(e.length<=t)return{preview:e,truncated:!1};let n=t,r=e.charCodeAt(n-1);return r>=55296&&r<=56319&&--n,{preview:e.slice(0,n),truncated:!0}}function Qe(e){switch(e){case`submitted`:return`status-ok`;case`waiting`:return`status-working`;case`attention`:return`status-warn`;default:return`status-idle`}}function $e(e){let t=Be(e.role),n=Qe(e.statusKind);return`<div class="member-row" data-meeting-seat-id="${N(e.seatId)}">
    <div class="member-id">
      ${qe(e.agentId,e.agentLabel)}
      <span class="member-name">${N(e.displayName||e.agentLabel)}</span>
      <span class="seat-role-badge ${t.presetId===`custom`?`is-custom`:``}">${N(t.badgeLabel)}</span>
    </div>
    <span class="member-state is-${e.statusKind}">
      <span class="status-dot ${n}" aria-hidden="true"></span>
      <span>${N(e.statusText)}</span>
    </span>
  </div>`}function et(e,t){return`<div class="panel-tabs" role="tablist" aria-label="会议视图">
    <button type="button" role="tab" class="panel-tab" id="tab-discussion" aria-selected="${String(e===`discussion`)}" data-action="switch-meeting-tab" data-meeting-tab="discussion">讨论记录</button>
    <button type="button" role="tab" class="panel-tab" id="tab-conclusion" aria-selected="${String(e===`conclusion`)}" data-action="switch-meeting-tab" data-meeting-tab="conclusion">${N(t)}</button>
  </div>`}function tt(e,t=420){let n=Be(e.role),r=e.expanded&&e.loadedText!==null?e.loadedText:e.preview,i=e.expanded?{preview:r,truncated:!1}:Ze(r,t),a=i.truncated?`${i.preview}…`:i.preview,o=e.expanded&&e.loadedText!==null&&e.nextOffset!==null,s;if(e.kind===`discussion`&&e.stance){let t=Ye(e.stance),n=e.candidateRevision===void 0?``:`<span class="proposal-rev-tag">第 ${e.candidateRevision} 版</span>`;s=`<div class="proposal-meta-group">
      <span class="stance-pill ${t.badgeClass}">${N(t.label)}</span>
      ${n}
    </div>`}else s=e.kind===`followup_answer`?`<div class="proposal-meta-group">
      <span class="stance-pill is-info">定向回答</span>
      ${e.candidateRevision===void 0?``:`<span class="proposal-rev-tag">第 ${e.candidateRevision} 版</span>`}
    </div>`:`<span class="proposal-kind-tag">首轮提案</span>`;let c=e.expanded&&e.suggestion?`<div class="proposal-suggestion"><strong>修改建议：</strong><span>${N(e.suggestion)}</span></div>`:``,l=e.canAskFollowup?`<button type="button" class="proposal-ask-btn ${e.targetedForFollowup?`is-targeted`:``}" data-action="ask-followup" data-statement-id="${N(e.statementId)}">
        ${Ke(`reply`)}
        <span>${e.targetedForFollowup?`正在引用此发言`:`请成员回应`}</span>
      </button>`:e.followupDisabledNote?`<span class="proposal-disabled-note">${N(e.followupDisabledNote)}</span>`:``;return`<article class="proposal-card ${e.highlighted?`is-highlighted`:``} ${e.targetedForFollowup?`is-targeted`:``}" id="stmt-${N(e.statementId)}" data-statement-id="${N(e.statementId)}" data-seat-id="${N(e.seatId)}" data-statement-kind="${e.kind}" tabindex="-1">
    <header class="proposal-head">
      <div class="proposal-author-group">
        ${qe(e.agentId,e.agentLabel)}
        <div class="proposal-author-text">
          <span class="proposal-author">${N(e.authorName||e.agentLabel)}</span>
          <span class="proposal-author-role ${n.presetId===`custom`?`is-custom`:``}">${N(n.badgeLabel)}</span>
        </div>
      </div>
      ${s}
    </header>
    ${e.followupContextHtml??``}
    <div class="proposal-body">
      <div class="proposal-text">${N(a)}</div>
      ${c}
      ${e.loadingFullText&&e.loadedText===null?`<p class="proposal-loading">正在读取完整发言…</p>`:``}
      ${e.textLoadError?`<div class="proposal-inline-error" role="alert">
              <span>${N(e.textLoadError)}</span>
              <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-statement-more" data-statement-id="${N(e.statementId)}">重试</button>
            </div>`:``}
      <div class="proposal-actions">
        <button type="button" class="proposal-expand-btn" data-action="toggle-statement" data-statement-id="${N(e.statementId)}" aria-expanded="${String(e.expanded)}" ${e.loadingFullText&&!e.expanded?`disabled`:``}>
          ${Ke(`chevron`,e.expanded?`is-rotated`:``)}
          <span>${e.expanded?`收起`:`查看全文`}</span>
        </button>
        ${o?`<button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-statement-more" data-statement-id="${N(e.statementId)}" ${e.loadingFullText?`disabled`:``}>
                ${Ke(`refresh`)}<span>${e.loadingFullText?`加载中…`:`加载后续正文`}</span>
              </button>`:``}
        ${l}
      </div>
    </div>
  </article>`}var nt={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function P(e){return e.replace(/[&<>"']/g,e=>nt[e]??e)}function rt(e,t){let n=He(e);return`<span class="agent-badge is-sm" aria-hidden="true" title="${P(t)}"><svg class="agent-icon"><use href="#${n}"/></svg></span>`}function it(e){switch(e){case`endorse`:return`is-ok`;case`oppose`:return`is-error`;case`reserve`:return`is-warn`;default:return`is-muted`}}function at(e){let t=`第 ${e.revisionNumber} 版`,n=e.isSuperseded?`<span class="candidate-rev-tag is-superseded">已被新版本替代</span>`:e.isCurrent?`<span class="candidate-rev-tag is-current">当前讨论版</span>`:``,r=e.positions.length===0?`<p class="candidate-empty-note">尚无针对此版本的明确表态记录。</p>`:`<div class="position-list">${e.positions.map(e=>{let t=it(e.stance),n=e.sourceStatementId?`<button type="button" class="source-jump-link" data-action="locate-statement" data-statement-id="${P(e.sourceStatementId)}">查看依据</button>`:``;return`<div class="position-row" data-seat-id="${P(e.seatId)}">
              <div class="position-row-head">
                <span class="position-seat">
                  ${rt(e.agentId,e.agentLabel)}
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
  </article>`}function ot(e){return e.length===0?`<section class="candidates-section" aria-label="候选方案">
      <div class="section-divider">候选方案</div>
      <div class="empty-timeline-card" role="status">
        <p>当前尚未形成明确的候选方案修订。</p>
      </div>
    </section>`:`<section class="candidates-section" aria-label="候选方案">
    <div class="section-divider">候选方案（${e.length}）</div>
    <div class="candidate-list">${e.map(at).join(``)}</div>
  </section>`}var st={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function F(e){return e.replace(/[&<>"']/g,e=>st[e]??e)}function ct(e){return`<svg class="icon" aria-hidden="true"><use href="#i-${e}"/></svg>`}function lt(e,t){let n=He(e);return`<span class="agent-badge is-sm" aria-hidden="true" title="${F(t)}"><svg class="agent-icon"><use href="#${n}"/></svg></span>`}function ut(e){return`<ul class="conclusion-list">${e.map(e=>{let t=e.sourceStatementId?`<button type="button" class="source-jump-link" data-action="locate-statement" data-statement-id="${F(e.sourceStatementId)}">${F(e.sourceLabel??`查看来源`)}</button>`:e.sourceLabel?`<span class="conclusion-source-tag">${F(e.sourceLabel)}</span>`:``;return`<li><span>${F(e.text)}</span>${t}</li>`}).join(``)}</ul>`}function dt(e){let t=`conclusion-banner is-info`,n=`round`;e.outcome===`consensus`?(t=`conclusion-banner is-ok`,n=`check`):e.outcome===`diverged`||e.outcome===`needs_attention`?(t=`conclusion-banner is-warn`,n=`alert`):e.outcome===`stopped`&&(t=`conclusion-banner is-muted`,n=`lock`);let r=e.endorsingSeats&&e.endorsingSeats.length>0?`<div class="endorsement-list">${e.endorsingSeats.map(e=>`<span class="endorsement-chip">${lt(e.agentId,e.agentLabel)}${ct(`check`)}<span>${F(e.seatName)}</span></span>`).join(``)}</div>`:``,i=e.finalCandidateTitle?`<section class="conclusion-block">
        <h3>${e.outcome===`consensus`?`最终方案`:`当前聚焦方案`} · ${F(e.finalCandidateTitle)}${e.finalCandidateRevision===void 0?``:`（第 ${e.finalCandidateRevision} 版）`}</h3>
        ${e.finalCandidateSummary?`<p class="conclusion-candidate-summary">${F(e.finalCandidateSummary)}</p>`:``}
        ${r}
      </section>`:``,a=e.unresolvedDisagreements.length>0?`<section class="conclusion-block">
          <h3>未解决分歧</h3>
          ${ut(e.unresolvedDisagreements)}
        </section>`:``,o=e.actionItems.length>0?`<section class="conclusion-block">
          <h3>实施待办</h3>
          ${ut(e.actionItems)}
        </section>`:``,s=e.hostSummary?`<section class="conclusion-block">
        <h3>原主持总结</h3>
        <div class="conclusion-host-summary">${F(e.hostSummary)}</div>
      </section>`:``,c=e.roundStopNote?`<p class="conclusion-footnote">${F(e.roundStopNote)}</p>`:``;return`<div class="conclusion-panel">
    <section class="${t}" role="${e.outcome===`needs_attention`||e.outcome===`diverged`?`alert`:`status`}">
      <div class="conclusion-banner-title">${ct(n)}<strong>${F(e.bannerTitle)}</strong></div>
      <p>${F(e.bannerDetail)}</p>
    </section>
    ${i}
    ${a}
    ${o}
    ${s}
    ${c}
  </div>`}var ft=n.min,pt=n.max,mt={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function ht(e){return e.replace(/[&<>"']/g,e=>mt[e]??e)}function gt(e,t=``){return`<svg class="icon ${t}" aria-hidden="true"><use href="#i-${e}"/></svg>`}var _t=[1,2,3,5];function vt(e,t=ft,n=pt){let r=e.trim();if(r.length===0)return{ok:!1,message:`请输入 ${t}–${n} 之间的整数。`};if(!/^[+-]?\d+$/.test(r))return{ok:!1,message:`请输入整数（不允许小数或非数字），范围 ${t}–${n}。`};let i=Number(r);return!Number.isSafeInteger(i)||i<t||i>n?{ok:!1,message:`最多交叉讨论轮数需在 ${t}–${n} 之间。`}:{ok:!0,value:i}}function yt(e,t){return typeof t==`number`&&Number.isSafeInteger(t)&&t>=1?`交叉第 ${e}/${t} 轮`:`交叉第 ${e} 轮`}function bt(e,t,n){return`交叉讨论 · ${typeof n==`number`&&Number.isSafeInteger(n)&&n>=1?`第 ${e}/${n} 轮`:`第 ${e} 轮`}（第 ${t} 版）`}function xt(e,t){return typeof e==`number`&&typeof t==`number`&&Number.isSafeInteger(t)&&t>=1&&e>=t}function St(e){return(e.allocatedCallLimit??0)+e.additionalCallLimit}function Ct(e){let t=e.min??ft,n=e.max??pt,r=e.errorHtml.length>0,i=e.effectiveValue===null?`需修正`:`最多 ${e.effectiveValue} 轮`,a=e.disabled||e.effectiveValue!==null&&e.effectiveValue<=t,o=e.disabled||e.effectiveValue!==null&&e.effectiveValue>=n,s=_t.filter(e=>e>=t&&e<=n).map(t=>`<button type="button" class="round-preset-btn ${e.effectiveValue===t?`is-active`:``}" data-action="set-max-rounds" data-rounds="${t}" aria-pressed="${String(e.effectiveValue===t)}" ${e.disabled?`disabled`:``}>${t} 轮</button>`).join(``);return`<details class="constraints-fold discussion-settings-fold" ${e.open||r?`open`:``} data-fold-id="discussion-settings">
    <summary class="discussion-settings-summary">
      <span class="disclosure-summary-left">${gt(`chevron`,`disclosure-chevron`)}<span>讨论设置</span></span>
      <span class="discussion-settings-value ${r?`is-invalid`:``}" id="discussion-rounds-summary">${ht(i)}</span>
    </summary>
    <div class="field-group constraints-fold-body">
      <div class="round-limit-row">
        <label class="field-label" for="config-max-rounds">最多交叉讨论轮数</label>
        <div class="round-stepper" role="group" aria-label="增减最多交叉讨论轮数">
          <button type="button" class="round-stepper-btn" data-action="step-max-rounds" data-delta="-1" aria-label="减少 1 轮" ${a?`disabled`:``}>${gt(`minus`)}</button>
          <input class="orca-input round-limit-input ${r?`is-invalid`:``}" id="config-max-rounds" name="${ht(e.fieldName)}" type="number" inputmode="numeric" min="${t}" max="${n}" step="1" value="${ht(e.rawInputValue)}" aria-describedby="config-max-rounds-help" aria-invalid="${String(r)}" ${e.disabled?`disabled`:``}>
          <button type="button" class="round-stepper-btn" data-action="step-max-rounds" data-delta="1" aria-label="增加 1 轮" ${o?`disabled`:``}>${gt(`plus`)}</button>
        </div>
      </div>
      <div class="round-controls-row">
        <div class="round-presets" role="group" aria-label="常用轮数快选">${s}</div>
      </div>
      <p class="field-help" id="config-max-rounds-help">首轮独立提案不计入；仅作本场讨论轮数上限，不等于模型调用预算。</p>
      <span class="field-error-slot" data-error-for="${ht(e.fieldName)}">${e.errorHtml}</span>
    </div>
  </details>`}var wt=r;function I(e,t){switch(e){case`permission_required`:return`当前插件未获自动提醒原主持权限，暂不可直接追问（需获批候选包启用）。`;case`followup_scope_denied`:return`本场会议未授予面板追问范围，不可在面板提交追问。`;case`discussion_not_ready`:return`首轮独立提案尚未收齐，盲提阶段暂不可定向追问。`;case`input_version_stale`:return`该发言属于较早版本，仅支持对当前版本的正式发言发起追问。`;case`meeting_closed`:return`会议已关闭归档，历史记录仅供只读回看。`;case`meeting_stopped`:return`会议已停止，不可再提交新的定向追问。`;case`budget_required`:case`budget_exhausted`:return`当前调用预算已用尽或未授权，需在原主持对话确认后再继续。`;case`followup_pending`:case`meeting_in_flight`:return`目标席位当前正在处理任务，请等待回报后再试。`;case`concurrency_limit`:return`已达当前并发上限，需等待在途任务完成后再派发。`;case`reminder_unavailable`:return`当前无法自动提醒原主持，请在原主持对话核对。`;case`host_binding_required`:case`host_binding_expired`:case`host_binding_unverified`:return`原主持会话状态待核验，暂不可自动提醒。`;case`not_implemented`:return`当前版本尚未启用面板定向追问。`;case`member_failed`:return`目标席位执行失败，请在原主持终端核对。`;case`followup_timeout`:return`提交或响应超时，状态不明；请先刷新核对，切勿新建请求重复提交。`;case`receipt_pending`:case`transport_error`:return`提交结果不明，草稿与原请求已保留；请刷新核对或按原请求重试。`;case`request_id_conflict`:return`该请求编号与历史内容冲突，请取消后重新发起。`;default:return t||`当前暂不可提交定向追问，请刷新核对会议状态。`}}function Tt(e,t,n){return e===`queued`?t===`sent`?{label:`已排队`,detail:`已持久化排队；提醒信件已送达 Orca 收件箱，待原主持读取后按序派发（尚未派发给成员）。`,reminderWarning:null}:t===`failed`?{label:`已排队`,detail:`已持久化排队，等待原主持按序派发。`,reminderWarning:`自动提醒原主持失败，请在原主持对话核对排队记录。`}:t===`unknown`?{label:`已排队`,detail:`已持久化排队，等待原主持按序派发。`,reminderWarning:`提醒原主持结果不明，请在原主持对话核对，切勿重复提交。`}:{label:`已排队`,detail:n?`已持久化排队（${I(n)}）`:`已持久化排队，等待原主持受理并按序派发。`,reminderWarning:null}:e===`reserved`?{label:`等待派发`,detail:`原主持已受理并预留额度，正在准备向目标席位派发。`,reminderWarning:null}:e===`dispatched`?{label:`已派发`,detail:`目标席位已正式收到任务，等待校验正式回答入库。`,reminderWarning:null}:e===`answered`?{label:`已回答`,detail:`正式回答已入库（不替代常规发言或共识认可票）。`,reminderWarning:null}:e===`unknown`?{label:`需要处理`,detail:n?I(n):`派发或回报结果不明，已暂停自动重试；请在原主持终端核对。`,reminderWarning:null}:e===`failed`?{label:`需要处理`,detail:n?I(n):`成员执行失败，原追问记录已保留。`,reminderWarning:null}:{label:`已取消`,detail:`该定向追问已取消，不再派发。`,reminderWarning:null}}function Et(e){return e.phase===`queued`||e.phase===`reserved`||e.phase===`dispatched`}var Dt={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function L(e){return e.replace(/[&<>"']/g,e=>Dt[e]??e)}function Ot(e,t=``){return`<svg class="icon ${t}" aria-hidden="true"><use href="#i-${e}"/></svg>`}function kt(e,t,n=!1){let r=He(e);return`<span class="agent-badge${n?` is-sm`:``}" aria-hidden="true" title="${L(t)}"><svg class="agent-icon"><use href="#${r}"/></svg></span>`}var At=0;function jt(){let e=globalThis.crypto;return e&&typeof e.randomUUID==`function`?`fu-${e.randomUUID()}`:(At+=1,`fu-${Date.now().toString(36)}-${At.toString(36)}-${Math.random().toString(36).slice(2,8)}`)}function Mt(e,t){if(e.length===0)return``;if(t){let n=e.find(e=>e.seatId!==t);if(n)return n.seatId}return e[0].seatId}function Nt(e,t,n,r){return e?e.scope.projectId===t&&e.scope.meetingId===n&&e.scope.inputVersion===r:!1}function Pt(e){return!!(e&&e.question.trim().length>0)}function Ft(e,t,n=jt()){return{scope:e,requestId:n,targetSeatId:t,question:``,open:!0,pendingSwitchStatementId:null,submitting:!1,submitError:null}}function It(e){let t=Ze(e.preview,110),n=t.truncated?`${t.preview}…`:t.preview;return`<button type="button" class="quote-ref" data-action="locate-statement" data-statement-id="${L(e.statementId)}">
    <span class="quote-ref-head">
      <span>引用 ${L(e.authorName)}</span>
      <span class="quote-ref-jump">定位原文</span>
    </span>
    <span class="quote-ref-excerpt">${L(n)}</span>
  </button>`}function Lt(e,t){let n=[];return t&&n.push(It(t)),e&&n.push(`<div class="msg-question-prompt"><strong>追问：</strong><span>${L(e)}</span></div>`),n.join(``)}function Rt(e){return e.length===0?``:`<div class="member-compact-pills">${e.map(e=>{let t=e.statusKind===`submitted`?`status-ok`:e.statusKind===`waiting`?`status-working`:e.statusKind===`attention`?`status-warn`:`status-idle`;return`<span class="member-pill" data-meeting-seat-id="${L(e.seatId)}">${kt(e.agentId,e.agentLabel,!0)}<span class="member-pill-name">${L(e.displayName||e.agentLabel)}</span><span class="status-dot ${t}" aria-hidden="true"></span><small>${L(e.statusText)}</small></span>`}).join(``)}</div>`}function zt(e){switch(e){case`answered`:return`is-ok`;case`dispatched`:case`reserved`:return`is-working`;case`failed`:case`unknown`:return`is-warn`;default:return`is-muted`}}function Bt(e){let t=zt(e.statusKind),n=e.statusKind===`answered`?`check`:e.statusKind===`failed`||e.statusKind===`unknown`?`alert`:e.statusKind===`dispatched`||e.statusKind===`reserved`?`reply`:`clock`,r=e.answerStatementId?`<button type="button" class="source-jump-link" data-action="locate-statement" data-statement-id="${L(e.answerStatementId)}">查看回答</button>`:``,i=e.reminderWarning?`<p class="followup-reminder-warn" role="status">${Ot(`alert`)}<span>${L(e.reminderWarning)}</span></p>`:``;return`<article class="followup-card is-${e.statusKind}" tabindex="-1">
    <header class="followup-card-head">
      <span class="followup-target-group">
        ${kt(e.targetAgentId,e.targetAgentLabel,!0)}
        <span class="followup-target-name">追问 → ${L(e.targetSeatName)}</span>
      </span>
      <span class="followup-head-right">
        <span class="stance-pill ${t}">${Ot(n)}<span>${L(e.statusLabel)}</span></span>
        ${r}
      </span>
    </header>
    ${e.quoteRef?It(e.quoteRef):``}
    <div class="followup-question">${L(e.question)}</div>
    ${e.statusDetail?`<p class="followup-meta">${L(e.statusDetail)}</p>`:``}
    ${i}
  </article>`}function Vt(e){let{draft:t,seats:n,referenceQuote:r,pendingSwitchQuote:i,capabilityDisabledReason:a}=e;if(!t)return``;let o=!!t.submitError?.retrySameRequest,s=t.submitting||o;if(!t.open){if(!Pt(t))return``;let e=Ze(t.question.trim(),48),n=e.truncated?`${e.preview}…`:e.preview;return`<div class="draft-restore-bar" id="followup-draft-restore" role="region" aria-label="已保留的追问草稿">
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
        </div>`:``,d=r?(()=>{let e=Ze(r.preview,90);return`<strong>引用 ${L(r.authorName)}：</strong><span>${L(e.truncated?`${e.preview}…`:e.preview)}</span>`})():`<strong>已引用所选正式发言</strong>`,f=s,p=n.map(e=>{let n=Be(e.role),r=t.targetSeatId===e.seatId,i=e.displayName||e.agentLabel,a=`${i}${e.displayName.trim()!==``&&e.displayName.trim()!==e.agentLabel.trim()?` · ${e.agentLabel}`:``}（${n.badgeLabel}）${e.busy?` · 忙碌`:``}`;return`<button type="button" class="target-seat-chip ${r?`is-selected`:``}" data-action="select-followup-target" data-seat-id="${L(e.seatId)}" aria-pressed="${String(r)}" title="${L(a)}" ${f?`disabled`:``}>
        ${kt(e.agentId,e.agentLabel,!0)}
        <span class="target-seat-name">${L(i)}</span>
        <span class="target-seat-role">${L(n.badgeLabel)}</span>
        ${e.busy?`<span class="target-seat-busy">忙碌</span>`:``}
      </button>`}).join(``),m=!t.submitting&&!l&&t.targetSeatId.length>0&&t.question.trim().length>0,h=t.submitting?`提交中…`:t.submitError?.retrySameRequest?`重试原请求`:`提交追问`;return`<form class="composer" id="followup-form" aria-label="定向追问" novalidate>
    <div class="composer-head">
      <span class="composer-title">${Ot(`reply`)}<span>定向追问</span></span>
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
    <textarea class="orca-textarea composer-textarea" id="followup-question-input" name="question" rows="2" maxlength="${wt}" aria-label="追问内容" placeholder="输入具体追问内容…" ${s||l?`disabled`:``}>${L(t.question)}</textarea>
    <div class="composer-foot">
      <span class="composer-hint">仅目标席位回应 · Cmd/Ctrl+Enter · Esc 收起</span>
      <button type="submit" class="orca-btn orca-btn-solid is-compact" id="followup-submit-btn" ${m?``:`disabled`}>${Ot(`arrow`)}<span>${h}</span></button>
    </div>
  </form>`}var Ht=new Set([`followup_pending`,`meeting_in_flight`,`concurrency_limit`]),Ut={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function R(e){return e.replace(/[&<>"']/g,e=>Ut[e]??e)}function z(e,t=``){return`<svg class="icon ${t}" aria-hidden="true"><use href="#i-${e}"/></svg>`}function B(e,t){let n=e.find(e=>e.id===t);return n?n.name:t}function Wt(e){return e===`object`?`oppose`:e}function Gt(e){return!e||e===`bound`?``:e===`expired`?`<section class="orca-callout is-warn" role="alert">
      <div class="callout-title">${z(`alert`)}<span>原主持会话已过期</span></div>
      <p>会议记录已保留，但原终端主持关联已失效；请在原终端重新确认。</p>
    </section>`:`<section class="orca-callout is-warn" role="alert">
    <div class="callout-title">${z(`alert`)}<span>原主持状态待核验</span></div>
    <p>暂时无法确认原终端主持状态，请在原终端核对，勿重复发起。</p>
  </section>`}function Kt(e,t){return(t||e.closedAt!==null&&e.closedAt!==void 0)&&e.phase===`awaiting_dispatch`&&e.dispatchedCount===0&&e.answeredCount===0}function qt(e){return e?e.reservedCount<e.callLimit?`remaining`:`exhausted`:`unknown`}function Jt(e){switch(qt(e)){case`remaining`:return`全部席位已提交首轮独立提案，尚未进入交叉讨论或形成共识；原主持将按已批准范围与可用额度组织讨论，仅扩大范围或新增额度时需另行批准。`;case`exhausted`:return`全部席位已提交首轮独立提案，尚未进入交叉讨论或形成共识；当前已批准额度已用尽，如需继续进入交叉讨论请在原主持对话另行批准新增额度。`;default:return`全部席位已提交首轮独立提案，尚未进入交叉讨论或形成共识；原主持按已批准范围与可用额度组织讨论，扩大范围或新增额度需另行批准。`}}function Yt(e){switch(qt(e)){case`remaining`:return`当前停在首轮收齐状态，不会由面板自动进入下一轮；原主持将按已批准范围与可用额度组织讨论，仅扩大范围或新增额度时需另行批准。`;case`exhausted`:return`当前停在首轮收齐状态；当前已批准额度已用尽，如需进入交叉讨论请在原主持对话另行批准新增额度。`;default:return`当前停在首轮收齐状态，不会由面板自动进入下一轮；原主持按已批准范围与可用额度组织讨论，扩大范围或新增额度需另行批准。`}}function Xt(e){switch(qt(e)){case`remaining`:return`已停在当前轮，不会自动开启下一轮；原主持可按已批准范围与可用额度继续组织，仅扩大范围或新增额度时需另行批准。`;case`exhausted`:return`已停在当前轮，不会自动开启下一轮；当前已批准额度已用尽，如需继续请在原主持对话另行批准新增额度。`;default:return`已停在当前轮，不会自动开启下一轮；原主持按已批准范围与可用额度组织后续讨论，扩大范围或新增额度需另行批准。`}}function Zt(e,t){if(t){if(e.phase===`consensus`&&e.conclusion?.outcome===`consensus`)return`<section class="waiting-strip is-complete" role="status">
        <div class="waiting-strip-title">${z(`check`)}<span>已结束 · 已达成全员共识</span></div>
        <p>全体在场成员已认可最终候选方案（第 ${e.conclusion.candidateRevision} 版），可切换“结论与依据”查看完整总结。</p>
      </section>`;if(e.phase===`disagreement`||e.conclusion?.outcome===`disagreement`){let t=e.conclusion?.candidateRevision??e.discussion?.candidate.revision;return`<section class="orca-callout is-warn" role="alert">
        <div class="callout-title">${z(`alert`)}<span>已结束 · 存在分歧</span></div>
        <p>${t?`针对第 ${t} 版候选方案未能达成全员一致认可并已关闭归档；`:`本场会议未达成全员共识并已关闭归档；`}以下记录保持只读。</p>
      </section>`}return Kt(e,!0)?`<section class="waiting-strip" role="status">
        <div class="waiting-strip-title">${z(`lock`)}<span>已结束 · 未进行讨论</span></div>
        <p>该会议在零派发状态下关闭，未进行首轮提案或交叉讨论，未形成共识。</p>
      </section>`:e.phase===`stopped`?`<section class="waiting-strip" role="status">
        <div class="waiting-strip-title">${z(`lock`)}<span>已结束 · 已停止</span></div>
        <p>该会议已停止并归档，已有发言保持只读保留，未形成共识。</p>
      </section>`:e.phase===`proposals_complete`?`<section class="waiting-strip" role="status">
        <div class="waiting-strip-title">${z(`lock`)}<span>已结束 · 仅完成首轮提案</span></div>
        <p>该会议在首轮提案收齐后关闭，未进入交叉讨论，未形成共识。</p>
      </section>`:`<section class="waiting-strip" role="status">
      <div class="waiting-strip-title">${z(`lock`)}<span>已结束 · 未收口</span></div>
      <p>该会议在未完成收口状态下关闭，已有记录保持只读保留，未形成共识。</p>
    </section>`}if(e.phase===`needs_attention`)return`<section class="orca-callout is-warn" role="alert">
      <div class="callout-title">${z(`alert`)}<span>部分席位需要处理</span></div>
      <p>存在派发失败或回报状态不明的席位，系统未自动重发；请在原主持终端核对。</p>
    </section>`;if(e.phase===`proposals_complete`)return`<section class="waiting-strip is-complete" role="status">
      <div class="waiting-strip-title">${z(`check`)}<span>首轮提案已收齐，待交叉讨论</span></div>
      <p>${Jt(e.budget)}</p>
    </section>`;if(e.phase===`consensus`&&e.conclusion?.outcome===`consensus`)return`<section class="waiting-strip is-complete" role="status">
      <div class="waiting-strip-title">${z(`check`)}<span>已达成全员共识</span></div>
      <p>全体在场成员已认可当前候选方案（第 ${e.conclusion.candidateRevision} 版），可切换“候选与结论”查看完整依据。</p>
    </section>`;if(e.phase===`disagreement`||e.conclusion?.outcome===`disagreement`){let t=e.conclusion?.candidateRevision??e.discussion?.candidate.revision,n=xt(e.discussion?.roundNumber,e.configuration.maxDiscussionRounds);return`<section class="orca-callout is-warn" role="alert">
      <div class="callout-title">${z(`alert`)}<span>本轮存在分歧 · 未达成共识</span></div>
      <p>${t?`针对第 ${t} 版候选方案存在反对、弃权或未确认票；`:``}${n&&e.discussion&&e.configuration.maxDiscussionRounds?`已达本场冻结的交叉讨论轮数上限（${e.discussion.roundNumber}/${e.configuration.maxDiscussionRounds} 轮），不可继续追加轮次，请按当前真实分歧收口。`:`已停在当前轮，未获准继续前不会自动开启下一轮。`}</p>
    </section>`}return e.phase===`stopped`?`<section class="waiting-strip" role="status">
      <div class="waiting-strip-title">${z(`lock`)}<span>会议已停止</span></div>
      <p>原主持已停止派发新任务，已有正式发言保持只读保留。</p>
    </section>`:``}function Qt(e,t,n,r,i){let a=t.get(e);if(!a)return{statementId:e,authorName:`历史分页中的原发言`,preview:`点击“定位原文”按需读取完整发言内容。`};let o=n.get(a.seatId),s=o?.agent??``,c=s?B(r,s):a.seatId;return{statementId:e,authorName:o?.displayName||c,preview:i[e]?.text||a.preview}}function $t(e){if(e.isReadOnlyHistory||e.panel.phase===`stopped`)return!1;let t=e.meetingFollowupCapability;return t?t.enabled?!0:Ht.has(t.reason):!1}function en(e){if(e.isReadOnlyHistory)return``;let t=e.meetingFollowupCapability;return!t||t.enabled||Ht.has(t.reason)?``:`<div class="followup-capability-notice" role="status">
    ${z(`info`)}
    <span>定向追问暂不可用：${R(I(t.reason))}</span>
  </div>`}function tn(e,t,n,r){let i=t.get(e.seatId),a=i?.agent??``,o=a?B(r.availableAgents,a):e.seatId,s=i?.displayName||o,c=r.statementTexts[e.statementId],l=c!==void 0&&(c.text.length>0||!c.loading&&!c.error),u=$t(r),d=e.inputVersion===r.panel.inputVersion,f=u&&d,p=u&&!d?`较早版本发言（不可追问）`:null,m,h;if(e.kind===`discussion`)h=e.candidateRevision;else if(e.kind===`followup_answer`){h=e.candidate?.candidateRevision;let i=r.followupDetails?.[e.requestId];m=Lt(i?.detail?.question??i?.question??(i?.loading?`正在读取追问正文…`:void 0),Qt(e.referenceStatementId,n,t,r.availableAgents,r.statementTexts))}return{statementId:e.statementId,seatId:e.seatId,agentId:a,agentLabel:o,authorName:s,role:i?.role??``,kind:e.kind,stance:e.kind===`discussion`?e.stance:void 0,candidateRevision:h,highlighted:r.highlightedStatementId===e.statementId,targetedForFollowup:!!r.composerOpen&&r.activeComposerSourceId===e.statementId,canAskFollowup:f,followupDisabledNote:p,followupContextHtml:m,preview:e.preview,loadedText:l?c.text:null,suggestion:c?.suggestion,nextOffset:c?c.nextOffset:null,expanded:!!r.expandedStatements[e.statementId],loadingFullText:!!c?.loading,textLoadError:c?.error?c.error.message:null}}function nn(e,t){let{panel:n,statements:r,statementTexts:i,availableAgents:a}=e,o=r.filter(e=>e.kind===`discussion`),s=new Map(r.filter(e=>e.kind===`proposal`).map(e=>[e.statementId,e])),c=[];if(n.discussion){let e=n.discussion.candidate,r=e.sourceStatementIds.map((e,n)=>{let r=s.get(e),i=r?t.get(r.seatId):void 0;return{statementId:e,label:i?.displayName?`${i.displayName} · 首轮提案`:`首轮提案 #${n+1}`}}),l=new Map;for(let t of o)t.candidateId===e.candidateId&&t.candidateRevision===e.revision&&l.set(t.seatId,t);let u=n.configuration.seats.map(e=>{let t=B(a,e.agent),r=e.displayName||t,o=l.get(e.seatId);if(!o)return{seatId:e.seatId,agentId:e.agent,agentLabel:t,seatName:r,stance:`missing`,stanceLabel:n.seatProgress.some(t=>t.seatId===e.seatId&&t.status===`answered`)?`表态尚未加载`:`未表态`};let s=Ye(o.stance),c=i[o.statementId];return{seatId:e.seatId,agentId:e.agent,agentLabel:t,seatName:r,stance:Wt(o.stance),stanceLabel:s.label,reason:c?.text||o.preview,suggestion:c?.suggestion,sourceStatementId:o.statementId}});c.push({candidateId:e.candidateId,title:`候选方案`,revisionNumber:e.revision,summary:e.text,isCurrent:!0,isSuperseded:!1,sources:r,positions:u})}let l=n.discussion?`${n.discussion.candidate.candidateId}#${n.discussion.candidate.revision}`:null,u=new Map;for(let e of o){let t=`${e.candidateId}#${e.candidateRevision}`;if(t===l)continue;let n=u.get(t);n||(n={candidateId:e.candidateId,revision:e.candidateRevision,items:[]},u.set(t,n)),n.items.push(e)}let d=[...u.values()].sort((e,t)=>t.revision-e.revision);for(let e of d){let n=e.items.map(e=>{let n=t.get(e.seatId),r=n?.agent??``,o=r?B(a,r):e.seatId,s=Ye(e.stance),c=i[e.statementId];return{seatId:e.seatId,agentId:r,agentLabel:o,seatName:n?.displayName||o,stance:Wt(e.stance),stanceLabel:s.label,reason:c?.text||e.preview,suggestion:c?.suggestion,sourceStatementId:e.statementId}});c.push({candidateId:e.candidateId,title:`候选方案`,revisionNumber:e.revision,summary:`早先讨论版本（已有更新修订）。`,isCurrent:!1,isSuperseded:!0,positions:n})}return c}function rn(e,t){let{panel:n,statements:r,statementTexts:i,meetingHistory:a,availableAgents:o}=e,s=n.discussion,c=n.conclusion,l=a?.hostSummary,u=new Map(r.map(e=>[e.statementId,e])),d=c?c.statementIds.map(e=>u.get(e)).filter(e=>!!(e&&e.kind===`discussion`)):s?r.filter(e=>e.kind===`discussion`&&e.candidateId===s.candidate.candidateId&&e.candidateRevision===s.candidate.revision):[],f=e=>{let n=t.get(e);return n?n.displayName||B(o,n.agent):e},p=[],m=[],h=[];for(let e of d){let n=t.get(e.seatId)?.agent??``,r=n?B(o,n):e.seatId,a=f(e.seatId),s=i[e.statementId],c=s?.text||e.preview;if(e.stance===`endorse`)h.push({seatId:e.seatId,agentId:n,agentLabel:r,seatName:a}),s?.suggestion&&m.push({text:`${a}：${s.suggestion}`,sourceStatementId:e.statementId,sourceLabel:`查看来源`});else{let t=e.stance===`object`?`反对`:`弃权`;p.push({text:`${a}（${t}）：${c}`,sourceStatementId:e.statementId,sourceLabel:`定位原文`}),s?.suggestion&&m.push({text:`${a} 建议：${s.suggestion}`,sourceStatementId:e.statementId,sourceLabel:`查看来源`})}}let g=!!e.isReadOnlyHistory;if(n.phase===`consensus`&&c?.outcome===`consensus`)return{outcome:`consensus`,bannerTitle:g?`已结束 · 已达成全员共识`:`已达成全员共识`,bannerDetail:g?`该会议已获全体在场席位（${n.configuration.seats.length}/${n.configuration.seats.length}）一致认可并关闭归档。`:`服务已确认全部在场席位（${n.configuration.seats.length}/${n.configuration.seats.length}）明确认可当前候选方案。`,finalCandidateTitle:`候选方案`,finalCandidateRevision:c.candidateRevision,finalCandidateSummary:s?.candidate.text,endorsingSeats:h,unresolvedDisagreements:[],actionItems:m,hostSummary:l,roundStopNote:g?void 0:`本轮已收口；如需归档结束或另起议题，请在原主持对话确认。`};if(n.phase===`disagreement`||c?.outcome===`disagreement`){let e=c?.candidateRevision??s?.candidate.revision,t=xt(s?.roundNumber,n.configuration.maxDiscussionRounds)&&s&&n.configuration.maxDiscussionRounds?`已达本场冻结的交叉讨论轮数上限（${s.roundNumber}/${n.configuration.maxDiscussionRounds} 轮），不可通过追加预算继续开轮，请按当前分歧收口或由原主持关闭归档。`:Xt(n.budget);return{outcome:`diverged`,bannerTitle:g?`已结束 · 存在分歧`:`存在分歧 · 未达成共识`,bannerDetail:g?`该会议未达成全员一致认可并已关闭归档，以下保留最终焦点方案、各方表态依据与原主持总结。`:`本轮未获得全体在场成员一致认可，已按分歧收口并保留各方依据。`,finalCandidateTitle:s||c?`候选方案`:void 0,finalCandidateRevision:e,finalCandidateSummary:s?.candidate.text,endorsingSeats:h.length>0?h:void 0,unresolvedDisagreements:p,actionItems:m,hostSummary:l,roundStopNote:g?void 0:t}}if(Kt(n,g))return{outcome:`stopped`,bannerTitle:`已结束 · 未进行讨论`,bannerDetail:`该会议在零派发状态下关闭，未进行首轮提案或交叉讨论，未形成共识。`,unresolvedDisagreements:[],actionItems:[],hostSummary:l};if(n.phase===`proposals_complete`)return{outcome:g?`stopped`:`paused_at_round`,bannerTitle:g?`已结束 · 仅完成首轮提案`:`首轮提案已收齐，待交叉讨论`,bannerDetail:g?`该会议在首轮独立提案收齐后关闭，未进入交叉讨论，未形成共识。`:`首轮独立提案仅用于收集各方方案，不代表已达成共识或会议结束。`,unresolvedDisagreements:[],actionItems:[],hostSummary:l,roundStopNote:g?void 0:Yt(n.budget)};if(n.phase===`discussion_running`){let e=s?.roundNumber??1;return g?{outcome:`stopped`,bannerTitle:`已结束 · 未收口`,bannerDetail:`该会议在交叉讨论第 ${e} 轮未完成收口时关闭，未形成共识。`,finalCandidateTitle:s||c?`候选方案`:void 0,finalCandidateRevision:s?.candidate.revision,finalCandidateSummary:s?.candidate.text,endorsingSeats:h.length>0?h:void 0,unresolvedDisagreements:p,actionItems:m,hostSummary:l}:{outcome:`in_progress`,bannerTitle:`交叉讨论第 ${e} 轮进行中`,bannerDetail:`本轮已收到 ${n.answeredCount}/${n.configuration.seats.length} 席位表态，尚待服务收口判定。`,finalCandidateTitle:s||c?`候选方案`:void 0,finalCandidateRevision:s?.candidate.revision,finalCandidateSummary:s?.candidate.text,endorsingSeats:h.length>0?h:void 0,unresolvedDisagreements:p,actionItems:m,hostSummary:l}}return n.phase===`needs_attention`?{outcome:`needs_attention`,bannerTitle:g?`已结束 · 未收口`:`部分席位待核对`,bannerDetail:g?`该会议存在未完成或异常席位并已关闭归档，未形成共识。`:`当前存在派发失败或结果不明的席位，暂无法形成有效结论。`,finalCandidateTitle:s||c?`候选方案`:void 0,finalCandidateRevision:s?.candidate.revision,finalCandidateSummary:s?.candidate.text,unresolvedDisagreements:p,actionItems:m,hostSummary:l}:n.phase===`stopped`?{outcome:`stopped`,bannerTitle:g?`已结束 · 已停止`:`会议已停止`,bannerDetail:g?`该会议已停止并关闭归档，已有发言保持只读保留，未形成共识。`:`原主持已停止本次会议，不再派发新任务；已有发言保持只读保留。`,finalCandidateTitle:s||c?`候选方案`:void 0,finalCandidateRevision:s?.candidate.revision,finalCandidateSummary:s?.candidate.text,unresolvedDisagreements:p,actionItems:m,hostSummary:l}:{outcome:g?`stopped`:`in_progress`,bannerTitle:g?`已结束 · 未收口`:n.phase===`awaiting_dispatch`?`会议已创建，成员尚未派发`:`首轮独立提案进行中`,bannerDetail:g?`该会议在首轮阶段关闭（已提交 ${n.answeredCount}/${n.configuration.seats.length}），未形成共识。`:`当前已提交首轮提案 ${n.answeredCount}/${n.configuration.seats.length}，尚未进入交叉讨论或形成结论。`,unresolvedDisagreements:[],actionItems:[],hostSummary:l}}function an(e,t){let n=e.locatedStatement;if(!n||e.statements.some(e=>e.statementId===n))return``;let r=e.statementTexts[n];if(r?.error&&!r.text)return`<section class="located-statement-box is-error" tabindex="-1" role="alert" aria-label="引用原文读取失败">
      <div class="located-statement-head">
        <span>无法读取所引用的原文</span>
        <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="dismiss-located-statement">关闭</button>
      </div>
      <p class="located-statement-err">${R(r.error.message)}</p>
      <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-statement-more" data-statement-id="${R(n)}">重试</button>
    </section>`;if(!r?.statement)return`<section class="located-statement-box" tabindex="-1" role="status" aria-label="已定位的引用原文">
      <div class="located-statement-head">
        <span>正在读取分页外引用原文…</span>
        <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="dismiss-located-statement">关闭</button>
      </div>
    </section>`;let i=tn({...r.statement,preview:r.text},t,new Map(e.statements.map(e=>[e.statementId,e])),e);return`<section class="located-statement-box" tabindex="-1" aria-label="已定位的引用原文">
    <div class="located-statement-head">
      <span>已定位到分页外原文 · ${R(i.authorName)}</span>
      <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="dismiss-located-statement">关闭</button>
    </div>
    ${tt(i)}
  </section>`}function on(e,t,n){let r=e.followups??[],i=r.filter(e=>e.phase!==`answered`&&e.phase!==`cancelled`);if(e.followupsStatus===`error`&&r.length===0&&e.followupsError&&e.followupsError.code!==`transport_error`)return`<div class="timeline-round-group" data-round-group="followups-queue">
      <div class="section-divider">定向追问状态</div>
      <div class="proposal-inline-error" role="alert">
        <span>${R(e.followupsError.message)}</span>
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-followups">重试</button>
      </div>
    </div>`;if(i.length===0&&!e.followupsNextCursor)return``;let a=i.map(r=>{let i=t.get(r.targetSeatId),a=i?.agent??``,o=a?B(e.availableAgents,a):r.targetSeatId,s=i?.displayName||o,c=Tt(r.phase,r.reminder,r.reason),l=e.followupDetails?.[r.requestId],u=l?.detail?.question??l?.question??(l?.error?`无法读取追问正文：${l.error.message}`:`正在读取追问正文…`),d=Qt(r.referenceStatementId,n,t,e.availableAgents,e.statementTexts);return Bt({followupId:r.requestId,targetSeatName:s,targetAgentId:a,targetAgentLabel:o,statusKind:r.phase,statusLabel:c.label,statusDetail:c.detail,question:u,quoteRef:d,answerStatementId:r.answerStatementId??null,reminderWarning:c.reminderWarning})}).join(``),o=e.followupsNextCursor!==null&&e.followupsNextCursor!==void 0?`<div class="timeline-more-row">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-more-followups" ${e.followupsLoadingMore?`disabled`:``}>
            ${z(`refresh`)}<span>${e.followupsLoadingMore?`加载中…`:`加载更多追问`}</span>
          </button>
        </div>`:``;return`<div class="timeline-round-group" data-round-group="followups-queue">
    <div class="section-divider">${e.isReadOnlyHistory?`未完成追问记录（${i.length}）`:`定向追问进行中（${i.length}）`}</div>
    <div class="proposal-list">${a}</div>
    ${o}
  </div>`}function sn(e,t){let{panel:n,statementsStatus:r,statements:i,statementsError:a,statementsNextCursor:o,statementsLoadingMore:s}=e,c=new Map(i.map(e=>[e.statementId,e])),l=en(e),u=an(e,t),d=on(e,t,c);if(r===`loading`&&i.length===0)return`<section class="proposals-section" aria-label="讨论记录">
      <div class="section-divider">讨论记录</div>
      ${l}
      ${u}
      ${d}
      <div class="empty-timeline-card" role="status">
        <div class="empty-timeline-title">${z(`refra`)}<span>正在读取发言记录…</span></div>
      </div>
    </section>`;if(r===`error`&&i.length===0){let e=n.discussion?`无法读取讨论记录`:`无法读取提案记录`;return`<section class="proposals-section" aria-label="讨论记录">
      <div class="section-divider">讨论记录</div>
      ${l}
      ${u}
      ${d}
      <div class="orca-callout is-error" role="alert">
        <div class="callout-title">${z(`alert`)}<span>${e}</span></div>
        <p>${R(a?.message??`读取会议发言失败。`)}</p>
        <div class="callout-actions">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-statements">
            ${z(`refresh`)}<span>重试</span>
          </button>
        </div>
      </div>
    </section>`}if(i.length===0){let t=!!e.isReadOnlyHistory,r=`暂无发言记录`,i=`当前未读取到正式发言。`;return Kt(n,t)?(r=`未进行讨论（零派发关闭）`,i=`该历史会议关闭前未派发任何成员席位，无正式发言记录。`):t?(r=`暂无已入库发言`,i=`该历史会议未记录任何正式发言。`):n.phase===`awaiting_dispatch`?(r=`会议已创建，成员尚未派发`,i=`当前尚未派发成员任务，暂无讨论发言。`):n.phase===`proposals_running`?(r=`首轮提案进行中`,i=`已派发成员正在独立准备提案，正式发言入库后会在此显示。`):n.phase===`discussion_running`?(r=`交叉讨论第 ${n.discussion?.roundNumber??1} 轮进行中`,i=`正在等待成员提交本轮交叉表态。`):n.phase===`needs_attention`?(r=`暂无已入库发言`,i=`部分席位派发或回报异常，请先在原主持终端核对。`):n.phase===`stopped`&&(r=`暂无已入库发言`,i=`会议已停止，未记录任何正式发言。`),`<section class="proposals-section" aria-label="讨论记录">
      <div class="section-divider">讨论记录（0）</div>
      ${l}
      ${u}
      ${d}
      <div class="empty-timeline-card" role="status">
        <div class="empty-timeline-title">${z(`refra`)}<span>${R(r)}</span></div>
        <p>${R(i)}</p>
      </div>
    </section>`}let f=i.filter(e=>e.kind===`proposal`),p=i.filter(e=>e.kind===`discussion`),m=i.filter(e=>e.kind===`followup_answer`),h=[],g=new Map,_=n.configuration.maxDiscussionRounds;for(let e of p){let t=g.get(e.roundId);if(t===void 0){t=h.length,g.set(e.roundId,t);let r=n.discussion&&n.discussion.roundId===e.roundId?n.discussion.roundNumber:t+1;h.push({roundId:e.roundId,roundLabel:bt(r,e.candidateRevision,_),candidateRevision:e.candidateRevision,items:[]})}h[t].items.push(e)}let v=[];f.length>0&&v.push(`
      <div class="timeline-round-group" data-round-group="proposals">
        <div class="section-divider">首轮独立提案（${f.length}）</div>
        <div class="proposal-list">${f.map(n=>tt(tn(n,t,c,e))).join(``)}</div>
      </div>
    `);for(let n=0;n<h.length;n+=1){let r=h[n];v.push(`
      <div class="timeline-round-group" data-round-group="discussion-${n+1}">
        <div class="section-divider">${R(r.roundLabel)}（${r.items.length}）</div>
        <div class="proposal-list">${r.items.map(n=>tt(tn(n,t,c,e))).join(``)}</div>
      </div>
    `)}n.discussion&&!g.has(n.discussion.roundId)&&(n.phase===`discussion_running`||n.phase===`needs_attention`||n.phase===`stopped`)&&v.push(`
      <div class="timeline-round-group" data-round-group="discussion-active-${n.discussion.roundNumber}">
        <div class="section-divider">${R(bt(n.discussion.roundNumber,n.discussion.candidate.revision,_))}</div>
        <div class="empty-timeline-card" role="status">
          <div class="empty-timeline-title">${z(`refra`)}<span>本轮交叉讨论尚未收到成员表态（${n.answeredCount}/${n.configuration.seats.length}）</span></div>
          <p>首轮提案已保留在上方；当前轮仅在成员正式回报入库后计入已提交。</p>
        </div>
      </div>
    `),m.length>0&&v.push(`
      <div class="timeline-round-group" data-round-group="followup-answers">
        <div class="section-divider">定向追问回答（${m.length}）</div>
        <div class="proposal-list">${m.map(n=>tt(tn(n,t,c,e))).join(``)}</div>
      </div>
    `);let y=a&&i.length>0?`<div class="proposal-inline-error" role="alert">
          <span>${R(a.message)}</span>
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-more-statements">重试</button>
        </div>`:``,b=o===null?``:`<div class="timeline-more-row">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-more-statements" ${s?`disabled`:``}>
            ${z(`refresh`)}<span>${s?`加载中…`:`加载更多发言`}</span>
          </button>
        </div>`;return`<section class="proposals-section" aria-label="讨论记录">
    ${l}
    ${u}
    ${v.join(``)}
    ${d}
    ${y}
    ${b}
  </section>`}function cn(e,t){let n=e.find(e=>e.isCurrent);if(!n)return``;let r=n.sources&&n.sources.length>0?`<div class="candidate-sources">
          <span class="candidate-sources-label">基于：</span>
          ${n.sources.map(e=>`<button type="button" class="source-jump-link" data-action="locate-statement" data-statement-id="${R(e.statementId)}">${R(e.label)}</button>`).join(``)}
        </div>`:``;return`<section class="active-candidate-strip" aria-label="本轮候选方案">
    <div class="active-candidate-head">
      <div class="candidate-title-group">
        <strong>第 ${t} 轮候选</strong>
        <span class="candidate-rev-badge">第 ${n.revisionNumber} 版</span>
      </div>
      <button type="button" class="source-jump-link" data-action="switch-meeting-tab" data-meeting-tab="conclusion">查看表态与结论</button>
    </div>
    <p class="active-candidate-text">${R(n.summary)}</p>
    ${r}
  </section>`}function ln(e,t){return t?`历史记录仅供只读回看；不会重新激活会议，也不会覆盖当前准备配置。`:e.seatProgress.some(e=>e.status===`reserved`||e.status===`dispatched`)?`当前有席位在途，不可直接空会议关闭；如需停止新派发请在原主持对话确认。`:e.phase===`awaiting_dispatch`&&e.dispatchedCount===0?`当前无在途席位；如需结束空会议，请在原主持对话确认，历史记录会保留。`:xt(e.discussion?.roundNumber,e.configuration.maxDiscussionRounds)?`已达本场交叉讨论轮数上限，不可继续追加轮次；如需结束归档请在原主持对话确认，历史记录会保留。`:`如需停止、结束归档，或扩大范围/新增额度，请在原主持对话确认，历史记录会保留。`}function un(e){let{panel:t,availableAgents:n,activeTab:r}=e,i=!!e.isReadOnlyHistory,a=t.configuration.seats,o=new Map(a.map(e=>[e.seatId,e])),s=new Map(t.seatProgress.map(e=>[e.seatId,e.status])),c=i?[]:(e.followups??[]).filter(Et),l=new Set(c.filter(e=>e.phase===`dispatched`||e.phase===`reserved`).map(e=>e.targetSeatId)),u=new Set(c.filter(e=>e.phase===`queued`).map(e=>e.targetSeatId)),d=a.map(e=>{let t=B(n,e.agent),r=Je(s.get(e.seatId)),i=r.kind,a=r.text;return l.has(e.seatId)&&r.kind!==`attention`?(i=`waiting`,a=`追问处理中`):u.has(e.seatId)&&r.kind===`submitted`&&(i=`waiting`,a=`追问排队中`),{seatId:e.seatId,agentId:e.agent,agentLabel:t,displayName:e.displayName||t,role:e.role,statusKind:i,statusText:a}}),f=d.length===0?`<div class="empty-seats-box"><p>暂无席位记录。</p></div>`:e.composerOpen?Rt(d):`<div class="member-rows">${d.map($e).join(``)}</div>`,p=t.configuration.constraints?`<details class="constraints-details" data-fold-id="meeting-constraints">
        <summary><span class="disclosure-summary-left">${z(`chevron`,`disclosure-chevron`)}<span>查看补充约束</span></span></summary>
        <pre class="constraints-pre">${R(t.configuration.constraints)}</pre>
      </details>`:``,m=t.discussion!==void 0&&(t.phase===`discussion_running`||t.phase===`consensus`||t.phase===`disagreement`||t.phase===`needs_attention`||t.phase===`stopped`),h=t.configuration.maxDiscussionRounds,g=m&&t.discussion?yt(t.discussion.roundNumber,h):`首轮提案`,_=[`<span class="metric-chip">${R(g)}</span>`,`<span class="metric-chip">已提交 ${t.answeredCount}/${a.length}</span>`];if(!m&&typeof h==`number`&&Number.isSafeInteger(h)&&h>=1&&_.push(`<span class="metric-chip">交叉上限 ${h} 轮</span>`),(t.dispatchedCount>0||t.phase===`awaiting_dispatch`)&&_.push(`<span class="metric-chip">已派发 ${t.dispatchedCount}</span>`),c.length>0&&_.push(`<span class="metric-chip">${c.length} 条追问待答</span>`),m&&t.discussion){let e=St(t.discussion);_.push(`<span class="metric-chip">本轮预算 ${t.discussion.reservedCount}/${e}</span>`),t.budget&&_.push(`<span class="metric-chip">累计预算 ${t.budget.reservedCount}/${t.budget.callLimit}</span>`)}else t.budget&&_.push(`<span class="metric-chip">预算 ${t.budget.reservedCount}/${t.budget.callLimit}</span>`);let v=nn(e,o),y=i||t.phase===`consensus`||t.phase===`disagreement`?`结论与依据`:`候选与结论`,b=t.conclusion?.statementIds.some(t=>!e.statements.some(e=>e.statementId===t))?`<div class="proposal-inline-error" role="status">
        <span>${R(e.statementsError?.message??`部分表态依据尚未加载；这不表示成员缺票。`)}</span>
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="${e.statementsNextCursor===null?`reload-statements`:`load-more-statements`}" ${e.statementsLoadingMore||e.statementsStatus===`loading`?`disabled`:``}>
          ${e.statementsLoadingMore?`加载中…`:`加载更多表态依据`}
        </button>
      </div>`:``,x=r===`conclusion`?`<div id="meeting-tabpanel" role="tabpanel" aria-labelledby="tab-conclusion">
          ${dt(rn(e,o))}
          ${b}
          ${ot(v)}
        </div>`:`<div id="meeting-tabpanel" role="tabpanel" aria-labelledby="tab-discussion">
          <section class="members-strip" aria-label="会议席位">
            <div class="members-strip-head">
              <span class="members-strip-title">${R(g)} · 参会席位（${a.length}）</span>
              <span class="members-strip-title">${e.composerOpen?`编辑追问时收拢`:`已提交 ${t.answeredCount}/${a.length}`}</span>
            </div>
            ${f}
          </section>
          ${t.discussion?cn(v,t.discussion.roundNumber):``}
          ${sn(e,o)}
        </div>`;return`${i?``:Gt(t.binding)}
  ${r===`conclusion`?``:Zt(t,i)}
  <section class="meeting-head" aria-label="${i?`历史会议`:`当前会议`}">
    <h2 class="meeting-topic">${R(t.topic)}</h2>
    <div class="meeting-stats">
      <div class="meeting-stats-left">${_.join(``)}</div>
    </div>
    ${p}
  </section>

  ${et(r,y)}
  ${x}

  <p class="meeting-close-note">${R(ln(t,i))}</p>`}var dn={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function V(e){return e.replace(/[&<>"']/g,e=>dn[e]??e)}function H(e,t=``){return`<svg class="icon ${t}" aria-hidden="true"><use href="#i-${e}"/></svg>`}function fn(e){if(e===null||!Number.isFinite(e))return``;let t=new Date(e);return Number.isNaN(t.getTime())?``:`${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,`0`)}-${String(t.getDate()).padStart(2,`0`)} ${String(t.getHours()).padStart(2,`0`)}:${String(t.getMinutes()).padStart(2,`0`)}`}function pn(e){return e===`consensus`?{badgeClass:`is-ok`,label:`已达成共识`}:e===`disagreement`?{badgeClass:`is-warn`,label:`存在分歧`}:{badgeClass:`is-muted`,label:`未形成结论`}}function mn(e){return e.closedAt!==null&&e.phase===`awaiting_dispatch`&&e.dispatchedCount===0&&e.answeredCount===0}function hn(e){return e.phase===`consensus`&&e.conclusion?.outcome===`consensus`?{pillText:`已结束 · 共识`,pillClass:`status-pill is-ok`,footerMeta:`历史会议（只读 · 已达成共识）`}:e.phase===`disagreement`||e.conclusion?.outcome===`disagreement`?{pillText:`已结束 · 存在分歧`,pillClass:`status-pill is-warn`,footerMeta:`历史会议（只读 · 存在分歧）`}:mn(e)?{pillText:`已结束 · 未讨论`,pillClass:`status-pill`,footerMeta:`历史会议（只读 · 零派发关闭）`}:e.phase===`stopped`?{pillText:`已结束 · 已停止`,pillClass:`status-pill`,footerMeta:`历史会议（只读 · 已停止）`}:e.phase===`proposals_complete`?{pillText:`已结束 · 首轮收齐`,pillClass:`status-pill`,footerMeta:`历史会议（只读 · 未交叉讨论）`}:{pillText:`已结束 · 未收口`,pillClass:`status-pill is-warn`,footerMeta:`历史会议（只读）`}}function gn(e){let t=fn(e.closedAt),n=e.hasMoreHistory?`${e.historyCount}+`:String(e.historyCount),r=e.historyCount>0?`<button type="button" class="orca-btn orca-btn-outline is-compact" data-action="toggle-history-drawer" aria-expanded="${String(e.drawerOpen)}">
          ${H(`history`)}<span>${e.drawerOpen?`收起列表`:`历史列表（${n}）`}</span>
        </button>`:``,i=e.hasActiveMeeting?`<button type="button" class="orca-btn orca-btn-solid is-compact" data-action="return-to-current">
        ${H(`undo`)}<span>返回当前会议</span>
      </button>`:`<button type="button" class="orca-btn orca-btn-outline is-compact" data-action="return-to-setup">
        ${H(`edit`)}<span>${e.hasUnsavedDraft?`返回草稿配置`:`返回准备配置`}</span>
      </button>`;return`<section class="history-topbar" aria-label="历史会议导航">
    <div class="history-topbar-left">
      <span class="history-readonly-badge">${H(`lock`)}<span>历史只读</span></span>
      ${t?`<span class="history-closed-time">结束于 ${V(t)}</span>`:``}
    </div>
    <div class="history-topbar-actions">
      ${r}
      ${i}
    </div>
  </section>`}function _n(){return`<section class="history-active-notice" role="status">
    ${H(`info`)}
    <span>当前有活动会议进行中，回看历史不会影响当前运行。</span>
  </section>`}function vn(e){if(e.status===`loading`&&e.items.length===0)return`<section class="history-drawer" aria-label="历史会议列表">
      <div class="empty-timeline-card" role="status">
        <div class="empty-timeline-title">${H(`history`)}<span>正在读取历史会议…</span></div>
      </div>
    </section>`;if(e.status===`error`&&e.items.length===0)return`<section class="history-drawer" aria-label="历史会议列表">
      <div class="orca-callout is-error" role="alert">
        <div class="callout-title">${H(`alert`)}<span>无法读取历史会议</span></div>
        <p>${V(e.error?.message??`读取历史会议列表失败。`)}</p>
        <div class="callout-actions">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-history">
            ${H(`refresh`)}<span>重试</span>
          </button>
        </div>
      </div>
    </section>`;if(e.items.length===0)return`<section class="history-drawer" aria-label="历史会议列表">
      <div class="empty-timeline-card" role="status">
        <div class="empty-timeline-title">${H(`history`)}<span>暂无历史会议记录</span></div>
        <p>当前项目还没有已结束的会议；结束归档后的会议结论与发言会在此只读保留。</p>
      </div>
    </section>`;let t=e.items.map((t,n)=>{let r=pn(t.outcome),i=t.meetingId===e.selectedMeetingId,a=fn(t.closedAt);return`<button type="button" class="history-item ${i?`is-selected`:``}" data-action="select-history-meeting" data-history-index="${n}" aria-current="${i?`true`:`false`}">
        <div class="history-item-head">
          <span class="history-item-topic">${V(t.topic||`未命名议题`)}</span>
          <span class="stance-pill ${r.badgeClass}">${V(r.label)}</span>
        </div>
        <div class="history-item-meta">
          <span>${t.seatCount} 席位</span>
          ${a?`<span class="stat-sep">·</span><span>${V(a)}</span>`:``}
        </div>
      </button>`}).join(``),n=e.error&&e.items.length>0?`<div class="proposal-inline-error" role="alert">
          <span>${V(e.error.message)}</span>
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-more-history">重试</button>
        </div>`:``,r=e.nextCursor===null?``:`<div class="timeline-more-row">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-more-history" ${e.loadingMore?`disabled`:``}>
            ${H(`refresh`)}<span>${e.loadingMore?`加载中…`:`加载更早历史`}</span>
          </button>
        </div>`;return`<section class="history-drawer" aria-label="历史会议列表">
    <div class="history-drawer-head">
      <span>历史会议（${e.items.length}${e.nextCursor?`+`:``}）</span>
      <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="reload-history">
        ${H(`refresh`)}<span>刷新</span>
      </button>
    </div>
    <div class="history-list" role="list">${t}</div>
    ${n}
    ${r}
  </section>`}function yn(e){let t=pn(e.outcome),n=fn(e.closedAt);return`<section class="recent-history-strip" aria-label="最近历史会议">
    <div class="recent-history-info">
      <div class="recent-history-title-row">
        ${H(`history`)}
        <span class="recent-history-label">最近已结束会议</span>
        <span class="stance-pill ${t.badgeClass}">${V(t.label)}</span>
      </div>
      <p class="recent-history-topic">${V(e.topic||`未命名议题`)}${n?` · ${V(n)}`:``}</p>
    </div>
    <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="open-recent-history">
      <span>回看记录</span>
    </button>
  </section>`}function bn(e){return`<div class="plugin-state-view">
    <section class="orca-callout is-error" role="alert">
      <div class="callout-title">${H(`alert`)}<span>无法读取历史会议详情</span></div>
      <p>${V(e.message)}</p>
      <div class="callout-actions">
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-selected-history">
          ${H(`refresh`)}<span>重试</span>
        </button>
      </div>
    </section>
  </div>`}function xn(){return`<div class="plugin-state-view">
    <section class="orca-callout is-info" role="status" aria-live="polite">
      <div class="callout-title">${H(`history`)}<span>正在读取历史会议详情…</span></div>
      <p>正在加载该会议的结论、候选方案与正式发言记录。</p>
    </section>
  </div>`}var Sn={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function U(e){return e.replace(/[&<>"']/g,e=>Sn[e]??e)}function W(e,t=``){return`<svg class="icon ${t}" aria-hidden="true"><use href="#i-${e}"/></svg>`}function Cn(){return{status:null,busy:`idle`,pendingPlan:null,planExpired:!1,error:null,lastRemoval:null,advancedOpen:!1}}function wn(e){let{state:t,getClient:n,now:r,notify:i,onInstalledReady:a,onRemoved:o}=e,s=0,c=0;return{async syncFromBusinessFailure(e){let r=n();if(!r)return`error`;if(t.busy===`applying`||t.busy===`removing`)return e.code===`integration_required`?`integration`:`error`;let i=++c,a=await r.readIntegration();return i===c?a.ok?(t.status=a.value,a.value.state===`approval_required`||a.value.state===`disabled`?(t.pendingPlan?.operation===`remove`&&(t.pendingPlan=null,t.planExpired=!1),`integration`):`error`):e.code===`integration_required`?(t.status?.state!==`disabled`&&(t.status={state:`approval_required`,mode:`inactive`,detail:e.message}),t.pendingPlan?.operation===`remove`&&(t.pendingPlan=null,t.planExpired=!1),`integration`):(t.status={state:`unavailable`,mode:`inactive`,detail:e.message},`error`):e.code===`integration_required`?`integration`:`error`},markBusinessReady(){c+=1,t.status={state:`ready`,mode:`application`},t.lastRemoval=null,t.busy===`planning_install`?(s+=1,t.busy=`idle`,t.pendingPlan=null,t.planExpired=!1,t.error=null):t.pendingPlan?.operation===`install`&&(t.pendingPlan=null,t.planExpired=!1,t.error=null)},async planInstall(){let e=n();if(!e||t.busy!==`idle`)return!1;let a=++s;t.busy=`planning_install`,t.error=null,t.planExpired=!1,i(!0);let o=await e.planIntegration(`install`);return a===s&&(t.busy=`idle`,t.status?.state===`ready`?(t.pendingPlan=null,t.planExpired=!1,t.error=null,i(!0),!1):o.ok?(t.pendingPlan=o.value,t.planExpired=G(o.value,r()),t.error=null,i(!0),!0):(t.pendingPlan=null,t.error=o.error,i(!0),!1))},async applyInstall(){let e=n(),o=t.pendingPlan;if(!e||t.busy!==`idle`||!o||o.operation!==`install`||o.conflicts.length>0)return!1;if(G(o,r()))return t.pendingPlan=null,t.planExpired=!0,t.error={code:`command_expired`,message:`安装计划已过期；必须重新预览最新安装计划后再手动确认。`},i(!0),!1;let l=++s,u=o.planId;t.busy=`applying`,t.error=null,i(!0);let d=await e.applyIntegration(u);return l===s&&(t.busy=`idle`,t.pendingPlan=null,d.ok?(c+=1,t.status=d.value,t.lastRemoval=null,d.value.state===`ready`?(t.error=null,t.planExpired=!1,i(!0),await a(),!0):(t.error={code:`integration_unavailable`,message:d.value.detail||`安装完成后应用通道尚未就绪，请重新检查。`},i(!0),!1)):(t.error=d.error,t.planExpired=d.error.message.includes(`过期`),i(!0),!1))},async planRemove(){let e=n();if(!e||t.busy!==`idle`)return!1;let a=++s;t.advancedOpen=!0,t.busy=`planning_remove`,t.error=null,t.planExpired=!1,i(!0);let o=await e.planIntegration(`remove`);return a===s&&(t.busy=`idle`,t.status&&t.status.state!==`ready`?(t.pendingPlan=null,t.planExpired=!1,i(!0),!1):o.ok?(t.pendingPlan=o.value,t.planExpired=G(o.value,r()),t.error=null,i(!0),!0):(t.pendingPlan=null,t.error=o.error,i(!0),!1))},async applyRemove(){let e=n(),a=t.pendingPlan;if(!e||t.busy!==`idle`||!a||a.operation!==`remove`||a.conflicts.length>0)return!1;if(G(a,r()))return t.pendingPlan=null,t.planExpired=!0,t.error={code:`command_expired`,message:`移除计划已过期；必须重新预览移除计划后再手动确认。`},i(!0),!1;let l=++s,u=a.planId;t.busy=`removing`,t.error=null,i(!0);let d=await e.removeIntegration(u);return l===s&&(t.busy=`idle`,t.pendingPlan=null,d.ok?(c+=1,t.status=d.value.state,t.lastRemoval=d.value,t.error=null,t.planExpired=!1,t.advancedOpen=!1,o(d.value),!0):(t.error=d.error,t.planExpired=d.error.message.includes(`过期`),i(!0),!1))},cancelPlan(){t.busy!==`applying`&&t.busy!==`removing`&&(s+=1,t.busy=`idle`,t.pendingPlan=null,t.planExpired=!1,t.error=null,i(!0))},dismissRemoval(){t.lastRemoval&&(t.lastRemoval=null,i(!0))}}}function G(e,t=Date.now()){return e?t>e.expiresAt:!1}function Tn(e){if(!Number.isFinite(e))return``;let t=new Date(e);return Number.isNaN(t.getTime())?``:`${String(t.getHours()).padStart(2,`0`)}:${String(t.getMinutes()).padStart(2,`0`)}:${String(t.getSeconds()).padStart(2,`0`)}`}function En(e){return e===`user-current-local-instance`?`当前本机 Orca 用户级实例（不写入业务项目）`:e}function Dn(e){return e.busy===`applying`?{pillText:`启用中`,pillClass:`status-pill is-working`,footerDotClass:`status-dot status-working`,footerHostText:`正在启用应用级接入…`,footerMetaText:`请等待后台完成写入`}:e.busy===`removing`?{pillText:`移除中`,pillClass:`status-pill is-working`,footerDotClass:`status-dot status-working`,footerHostText:`正在移除应用级接入…`,footerMetaText:`用户修改与历史将保留`}:e.status?.state===`disabled`?{pillText:`已停用`,pillClass:`status-pill`,footerDotClass:`status-dot status-info`,footerHostText:`应用级接入已停用`,footerMetaText:`可在上方重新授权启用`}:e.status?.state===`unavailable`?{pillText:`暂不可用`,pillClass:`status-pill is-error`,footerDotClass:`status-dot status-error`,footerHostText:`应用级接入暂不可用`,footerMetaText:``}:{pillText:`待启用`,pillClass:`status-pill`,footerDotClass:`status-dot status-info`,footerHostText:`需一次性安装授权`,footerMetaText:`仅写入用户目录，不改业务项目`}}function On(e,t){return e.length===0?`<p class="integration-empty-note">${U(t)}</p>`:`<ul class="integration-path-list">${e.map(e=>`<li><code>${U(e)}</code></li>`).join(``)}</ul>`}function kn(e){return e.length===0?`<p class="integration-empty-note">目标文件均已存在且与当前版本一致，确认后直接激活本组件授权。</p>`:`<ul class="integration-file-list">${e.map(e=>{let t=e.action===`create`?`新建`:`更新`;return`<li class="integration-file-row">
        <span class="stance-pill ${e.action===`create`?`is-info`:`is-warn`}">${t}</span>
        <code>${U(e.path)}</code>
      </li>`}).join(``)}</ul>`}function An(e){return e.length===0?``:`<div class="orca-callout is-error integration-conflicts" role="alert">
    <div class="callout-title">${W(`alert`)}<span>检测到 ${e.length} 项冲突，暂不可确认</span></div>
    <ul class="integration-conflict-list">${e.map(e=>`<li>${U(e)}</li>`).join(``)}</ul>
    <p class="callout-note">请先处理上述冲突后重新预览计划；系统不会自动覆盖外来或被修改的文件。</p>
  </div>`}function jn(e){let t=e.issues.length>0,n=t?`orca-callout is-warn`:`waiting-strip is-complete`,r=t?`应用级接入已停用（部分路径存在提示）`:`应用级接入已移除并停用`,i=t?`<div class="integration-block">
        <div class="integration-block-label">未自动清理或异常路径（${e.issues.length}）</div>
        <ul class="integration-issue-list">${e.issues.map(e=>`<li class="integration-issue-item"><code>${U(e.path)}</code><span class="integration-issue-msg">${U(e.message)}</span></li>`).join(``)}</ul>
      </div>`:``;return`<section class="${n} integration-receipt" id="integration-removal-receipt" role="${t?`alert`:`status`}">
    <div class="integration-receipt-head">
      <div class="callout-title">${W(t?`alert`:`check`)}<span>${r}</span></div>
      <button type="button" class="orca-icon-btn" data-action="integration-dismiss-removal" aria-label="关闭移除结果提示">
        ${W(`close`)}
      </button>
    </div>
    <p>已停用 Refra 应用级通道。用户自行修改的文件与历史会议记录均已保留；卸载插件不会自动清理用户目录。</p>
    <div class="integration-block">
      <div class="integration-block-label">已移除受管文件（${e.removed.length}）</div>
      ${On(e.removed,`本次无需移除受管文件。`)}
    </div>
    <div class="integration-block">
      <div class="integration-block-label">已保留路径（${e.preserved.length}）</div>
      ${On(e.preserved,`无额外保留路径记录。`)}
    </div>
    ${i}
  </section>`}function Mn(e,t,n){let r=t!==`idle`,i=e.conflicts.length>0,a=r||n||i,o=Tn(e.expiresAt),s=n?`<span class="stance-pill is-warn">计划已过期</span>`:i?`<span class="stance-pill is-error">存在 ${e.conflicts.length} 项冲突</span>`:`<span class="stance-pill is-ok">可确认启用</span>`,c=n?`<div class="orca-callout is-warn" role="alert">
        <div class="callout-title">${W(`alert`)}<span>当前安装计划已过期</span></div>
        <p>为确保写入范围与当前磁盘一致，必须重新预览最新计划后再手动确认，系统不会自动确认新范围。</p>
      </div>`:``;return`<section class="integration-card integration-plan-card" id="integration-install-plan" aria-label="安装计划预览">
    <div class="integration-card-head">
      <div class="integration-card-title">${W(`shield`)}<h2>预览安装计划</h2></div>
      ${s}
    </div>

    <div class="integration-meta-block">
      <div class="integration-meta-row">
        <span class="integration-meta-label">作用范围</span>
        <span class="integration-meta-value">${U(En(e.scope))}</span>
      </div>
      <div class="integration-meta-row">
        <span class="integration-meta-label">权限与边界</span>
        <span class="integration-meta-value">仅在以下 2 个用户级目录写入插件通信与共享技能元数据；不修改业务项目，不自动建会或调用模型成员。</span>
      </div>
      ${o?`<div class="integration-meta-row">
              <span class="integration-meta-label">计划有效期</span>
              <span class="integration-meta-value">至 ${U(o)}（过期或文件变化须重新预览）</span>
            </div>`:``}
    </div>

    ${c}
    ${An(e.conflicts)}

    <div class="integration-block">
      <div class="integration-block-label">涉及用户级目录（${e.directories.length}）</div>
      ${On(e.directories,`无目标目录。`)}
    </div>

    <div class="integration-block">
      <div class="integration-block-label">待写入文件清单（${e.files.length}）</div>
      ${kn(e.files)}
    </div>

    <p class="integration-footnote">启用后将持久生效，后续开会无需重复安装；可随时在“设置与诊断”的高级区移除（卸载插件不会自动清理用户目录）。</p>

    <div class="integration-actions">
      <button type="button" class="orca-btn orca-btn-solid" id="integration-confirm-install-btn" data-action="integration-apply-install" ${a?`disabled`:``}>
        ${W(`check`)}<span>${t===`applying`?`安装启用中…`:`确认安装并启用`}</span>
      </button>
      <button type="button" class="orca-btn orca-btn-outline" data-action="integration-plan-install" ${r?`disabled`:``}>
        ${W(`refresh`)}<span>${t===`planning_install`?`重新预览中…`:`重新预览`}</span>
      </button>
      <button type="button" class="orca-btn orca-btn-ghost" data-action="integration-cancel-plan" ${r?`disabled`:``}>取消</button>
    </div>
  </section>`}function Nn(e){let{integration:t,readError:n,hasLocalDraft:r}=e,i=e.nowMs??Date.now(),a=t.busy!==`idle`,o=t.status?.state===`disabled`,s=t.pendingPlan?.operation===`install`?t.pendingPlan:null,c=t.planExpired||G(s,i),l=t.lastRemoval?jn(t.lastRemoval):``,u=t.error?`<section class="orca-callout is-error" id="integration-error-banner" role="alert">
        <div class="callout-title">${W(`alert`)}<span>${t.planExpired?`安装计划已失效`:`操作未完成`}</span></div>
        <p>${U(t.error.message)}</p>
        <p class="callout-note">旧计划不可复用；请重新预览最新安装计划并核对目录清单后再确认。</p>
        <div class="callout-actions">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="integration-plan-install" ${a?`disabled`:``}>
            ${W(`refresh`)}<span>${t.busy===`planning_install`?`正在生成计划…`:`重新预览安装计划`}</span>
          </button>
        </div>
      </section>`:``,d=r?`<p class="integration-draft-note">未保存的本地配置草稿已保留，启用后可继续编辑。</p>`:``;if(s)return`<div class="plugin-state-view integration-view">
      ${l}
      ${u}
      ${Mn(s,t.busy,c)}
      ${d}
    </div>`;let f=t.status?.detail||n?.message||``,p=o?`重新启用 Refra`:`启用 Refra`,m=o?`Refra 应用级接入当前已停用；原用户修改与历史记录已保留。如需恢复使用，请先预览安装计划并确认授权。`:`首次使用 Refra 前需完成一次性用户级安装授权，仅写入本机应用数据目录与共享技能目录，不会改动任何业务项目。`;return`<div class="plugin-state-view integration-view">
    ${l}
    ${u}
    <section class="integration-card" id="integration-onboarding-card" aria-label="启用 Refra 应用级接入">
      <div class="integration-card-head">
        <div class="integration-card-title">${W(`shield`)}<h2>${p}</h2></div>
        <span class="stance-pill is-muted">${o?`已停用`:`一次性授权`}</span>
      </div>
      <p class="integration-summary">${m}</p>
      ${f?`<p class="integration-backend-detail">${U(f)}</p>`:``}
      <ul class="integration-highlights">
        <li>仅写入本机用户目录与共享技能目录，业务项目全程只读。</li>
        <li>点击下方按钮先预览真实目录、文件清单与冲突，核对并确认后才写入。</li>
        <li>启用后自动持久生效，每次开会无需重复安装，也不会自动调用成员模型。</li>
      </ul>
      ${d}
      <div class="integration-actions">
        <button type="button" class="orca-btn orca-btn-solid" id="integration-enable-btn" data-action="integration-plan-install" ${a?`disabled`:``}>
          ${W(`shield`)}<span>${t.busy===`planning_install`?`正在生成安装计划…`:t.busy===`reading`?`正在检查状态…`:`启用 Refra（预览计划）`}</span>
        </button>
        <button type="button" class="orca-btn orca-btn-outline" data-action="reload" ${a?`disabled`:``}>
          ${W(`refresh`)}<span>重新检查</span>
        </button>
      </div>
    </section>
  </div>`}function Pn(e){let{integration:t}=e,n=e.nowMs??Date.now(),r=t.busy!==`idle`,i=t.pendingPlan?.operation===`remove`?t.pendingPlan:null,a=t.planExpired||G(i,n),o=t.advancedOpen||i!==null||t.busy===`planning_remove`||t.busy===`removing`||t.error!==null,s=t.error?`<div class="orca-callout is-error integration-settings-alert" id="integration-remove-error" role="alert">
        <div class="callout-title">${W(`alert`)}<span>移除操作未完成</span></div>
        <p>${U(t.error.message)}</p>
        <div class="callout-actions">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="integration-plan-remove" ${r?`disabled`:``}>
            ${W(`refresh`)}<span>重新预览移除计划</span>
          </button>
        </div>
      </div>`:``,c;if(i){let e=i.conflicts.length>0,n=r||a||e,o=Tn(i.expiresAt);c=`<div class="integration-remove-review" id="integration-remove-plan" aria-label="移除应用级接入计划确认">
      <div class="integration-remove-head">
        <strong>确认移除应用级接入</strong>
        ${a?`<span class="stance-pill is-warn">计划已过期</span>`:e?`<span class="stance-pill is-error">存在 ${i.conflicts.length} 项冲突</span>`:`<span class="stance-pill is-warn">需显式确认</span>`}
      </div>
      ${a?`<div class="orca-callout is-warn integration-settings-alert" role="alert">
              <div class="callout-title">${W(`alert`)}<span>移除计划已过期</span></div>
              <p>请重新预览移除计划后再确认，系统不会自动确认新范围。</p>
            </div>`:``}
      ${An(i.conflicts)}
      <div class="integration-block">
        <div class="integration-block-label">受管用户级目录（${i.directories.length}）</div>
        ${On(i.directories,`无受管目录。`)}
      </div>
      ${o?`<p class="integration-footnote">计划有效期至 ${U(o)}；若文件变化或过期必须重新预览。</p>`:``}
      <p class="integration-remove-policy">移除后将停用应用级通道并清理本组件托管的未改动文件；<strong>用户自行修改过的文件及既有会议历史记录会被保留</strong>。卸载插件时不会自动清理用户目录。</p>
      <div class="integration-actions">
        <button type="button" class="orca-btn orca-btn-danger is-compact" id="integration-confirm-remove-btn" data-action="integration-apply-remove" ${n?`disabled`:``}>
          ${W(`trash`)}<span>${t.busy===`removing`?`正在移除…`:`确认移除应用级接入`}</span>
        </button>
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="integration-plan-remove" ${r?`disabled`:``}>
          ${W(`refresh`)}<span>重新预览</span>
        </button>
        <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="integration-cancel-plan" ${r?`disabled`:``}>取消</button>
      </div>
    </div>`}else c=`<div class="integration-remove-intro">
      <p class="integration-remove-policy">当前已启用用户级应用通道。移除属于高级维护操作，会保留用户自行修改的文件与已有会议历史记录；请注意卸载插件时不会自动清理用户目录，如需停用清理请在此主动执行。</p>
      <div class="integration-actions">
        <button type="button" class="orca-btn orca-btn-outline is-compact" id="integration-plan-remove-btn" data-action="integration-plan-remove" ${r?`disabled`:``}>
          ${W(`trash`)}<span>${t.busy===`planning_remove`?`正在生成移除计划…`:`移除应用级接入…`}</span>
        </button>
      </div>
    </div>`;return`<details class="integration-advanced-fold" id="integration-settings-section" data-fold-id="integration-settings" ${o?`open`:``}>
    <summary class="integration-advanced-summary">
      <span class="disclosure-summary-left">${W(`chevron`,`disclosure-chevron`)}<span>高级 · 应用级接入管理</span></span>
      <span class="stance-pill is-ok">已启用</span>
    </summary>
    <div class="integration-advanced-body">
      ${s}
      ${c}
    </div>
  </details>`}var Fn={"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`};function K(e){return e.replace(/[&<>"']/g,e=>Fn[e]??e)}function In(){return{topic:``,constraints:``,seats:[]}}function Ln(e){return e?{topic:e.topic,constraints:e.constraints,seats:e.seats.map(e=>({seatId:e.seatId,displayName:e.displayName,agent:e.agent,role:e.role})),...e.maxDiscussionRounds===void 0?{}:{maxDiscussionRounds:e.maxDiscussionRounds}}:In()}function Rn(e,t){let n=e.maxDiscussionRounds??3,r=t.maxDiscussionRounds??3;if(e.topic!==t.topic||e.constraints!==t.constraints||n!==r||e.seats.length!==t.seats.length)return!1;for(let n=0;n<e.seats.length;n+=1){let r=e.seats[n],i=t.seats[n];if(!r||!i||r.seatId!==i.seatId||r.displayName!==i.displayName||r.agent!==i.agent||r.role!==i.role)return!1}return!0}function zn(e,t){return e.hostId===t.hostId&&e.projectId===t.projectId&&e.workspaceId===t.workspaceId}function Bn(e){return{hostStatus:e?`loading`:`no_host`,isRefreshing:!1,panel:null,configProject:null,configRevision:null,savedConfiguration:null,draft:In(),maxRoundsInput:`3`,maxRoundsError:null,dirty:!1,remoteConfigNotice:null,readError:null,saveStatus:`idle`,saveError:null,catalogStatus:e?`loading`:`idle`,availableAgents:[],catalogError:null,statementsMeetingId:null,statementsStatus:`idle`,statements:[],statementsNextCursor:null,statementsLoadingMore:!1,statementsError:null,expandedStatements:{},statementTexts:{},meetingHistory:null,followupsStatus:`idle`,followups:[],followupsNextCursor:null,followupsLoadingMore:!1,followupsError:null,followupDetails:{},meetingFollowupCapability:null,followupTargetCapability:null,followupDraft:null,locatedStatement:null,viewMode:`current`,userPinnedSetup:!1,historyOpenedManually:!1,historyListStatus:`idle`,historyItems:[],historyNextCursor:null,historyLoadingMore:!1,historyListError:null,historyDrawerOpen:!1,selectedHistoryMeetingId:null,selectedHistoryStatus:`idle`,selectedHistoryDetail:null,selectedHistoryError:null,historyStatementsStatus:`idle`,historyStatements:[],historyStatementsNextCursor:null,historyStatementsLoadingMore:!1,historyStatementsError:null,historyExpandedStatements:{},historyStatementTexts:{},historyFollowupsStatus:`idle`,historyFollowups:[],historyFollowupsNextCursor:null,historyFollowupsLoadingMore:!1,historyFollowupsError:null,historyFollowupDetails:{},historyLocatedStatement:null,historyMeetingTab:`conclusion`,historyHighlightedStatementId:null,meetingTab:`discussion`,highlightedStatementId:null,agentPickerOpen:!1,expandedSeatId:null,customRoleSeatIds:{},diagnosticsOpen:!1,integration:Cn()}}function Vn(e){return e.replace(/\.(\d+)\./g,`[$1].`).replace(/\.(\d+)$/g,`[$1]`)}function Hn(e,t){if(!e||e.length===0)return[];let n=Vn(t);return e.filter(e=>Vn(e.field)===n)}function Un(e){if(!e)return[];let t=new Set;for(let n of e){let e=/^seats\[(\d+)\]\./.exec(Vn(n.field));e&&e[1]&&t.add(Number(e[1]))}return[...t]}function q(e,t){if(!e)return null;if(!e.fields||e.fields.length===0)return e.code===`invalid_input`||e.code===`agent_unavailable`?null:e;let n=e.fields.filter(e=>!t(Vn(e.field)));return n.length===0?null:{code:e.code,message:e.message,fields:n}}function J(e){if(e.maxRoundsError!==null)return!0;let t=e.savedConfiguration??In();return!Rn(e.draft,t)}function Wn(e,t){return e.find(e=>e.id===t)}function Gn(e){e.statementsMeetingId=null,e.statementsStatus=`idle`,e.statements=[],e.statementsNextCursor=null,e.statementsLoadingMore=!1,e.statementsError=null,e.expandedStatements={},e.statementTexts={},e.meetingHistory=null,e.followupsStatus=`idle`,e.followups=[],e.followupsNextCursor=null,e.followupsLoadingMore=!1,e.followupsError=null,e.followupDetails={},e.meetingFollowupCapability=null,e.followupTargetCapability=null,e.followupDraft=null,e.locatedStatement=null,e.highlightedStatementId=null}function Kn(e){e.selectedHistoryMeetingId=null,e.selectedHistoryStatus=`idle`,e.selectedHistoryDetail=null,e.selectedHistoryError=null,e.historyStatementsStatus=`idle`,e.historyStatements=[],e.historyStatementsNextCursor=null,e.historyStatementsLoadingMore=!1,e.historyStatementsError=null,e.historyExpandedStatements={},e.historyStatementTexts={},e.historyFollowupsStatus=`idle`,e.historyFollowups=[],e.historyFollowupsNextCursor=null,e.historyFollowupsLoadingMore=!1,e.historyFollowupsError=null,e.historyFollowupDetails={},e.historyLocatedStatement=null,e.historyMeetingTab=`conclusion`,e.historyHighlightedStatementId=null}function qn(e){e.viewMode=`current`,e.userPinnedSetup=!1,e.historyOpenedManually=!1,e.historyListStatus=`idle`,e.historyItems=[],e.historyNextCursor=null,e.historyLoadingMore=!1,e.historyListError=null,e.historyDrawerOpen=!1,Kn(e)}function Jn(e){switch(e){case`revision_conflict`:return`请先重新读取最新配置，再决定是否重新保存；当前本地更改已保留。`;case`project_changed`:return`当前工作区已切换，请重新读取以对齐目标项目。`;case`project_unresolved`:case`project_root_unverified`:return`请在 Orca 中打开有效项目工作区后重试。`;case`host_binding_required`:return`请在当前终端对话确认议题和成员，由原主持发起会议。`;case`host_binding_expired`:return`原主持会话关联已过期，请在原终端重新确认或发起后再刷新。`;case`host_binding_unverified`:return`原主持状态待核验，请在原终端核对后再刷新。`;case`agent_catalog_unavailable`:return`暂时无法获取 Orca 可用 Agent 列表，请点击重试加载目录。`;case`agent_unavailable`:return`部分席位使用的 Agent 当前不可用，请展开对应席位更换为可用 Agent 后再保存。`;case`budget_required`:case`budget_exhausted`:case`concurrency_limit`:case`claim_unavailable`:return`当前派发受预算或并发限制，请在原主持终端确认后再继续。`;case`discussion_not_ready`:case`discussion_mismatch`:case`materials_too_large`:return`交叉讨论前置条件或材料校验未通过，请在原主持终端核对当前轮次状态。`;case`discussion_round_limit`:return`已达本场冻结的交叉讨论轮数上限，不可继续追加轮次；请按当前分歧收口或关闭归档。`;case`host_run_pending`:return`原主持会话正在初始化首场会议，请稍后刷新查看状态。`;case`attempt_mismatch`:case`dispatch_mismatch`:case`report_unverified`:case`report_conflict`:return`部分成员回报校验异常，请在原主持终端核对原始回执。`;case`statement_not_found`:return`未找到对应发言记录，请刷新会议列表核对。`;case`active_meeting_exists`:return`当前项目已有活动会议，请刷新查看最新状态。`;case`meeting_not_found`:case`meeting_in_flight`:return`请刷新查看当前会议状态。`;case`storage_unavailable`:case`sqlite_unavailable`:return`本地存储暂时不可用，当前草稿已保留，请稍后刷新核对。`;case`receipt_pending`:case`transport_error`:return`通信结果不明，系统未自动重试写入；请先重新读取核对实际状态。`;case`contract_version_unsupported`:case`invalid_response`:return`插件返回数据与面板版本不匹配，请核对插件版本后重试。`;case`invalid_input`:return`请按标红提示修正后再保存。`;case`integration_required`:return`请先完成一次用户级安装授权以启用 Refra 通道。`;case`integration_unavailable`:return`应用级接入当前不可用，请核对上方原因后重试检查。`;default:return`请先重新读取核对状态。`}}function Yn(e,t,n={}){let i=Bn(e!==null),a=e?Fe(e):null,o=n.now??Date.now,s=0,c=0,l=0,u=0,d=0,f=0,p=0,m=0,h=0,g=0,_=0,v=0,y=new WeakMap;function b(e){t?.(i,e)}let x=wn({state:i.integration,getClient:()=>a,now:o,notify:b,onInstalledReady:async()=>{await Promise.all([A(`event_sync`),S()])},onRemoved:e=>{++s,++c,i.saveStatus=`idle`,++u,++d,++f,++p,++m,++h,++g,++_,++v,Gn(i),qn(i),i.panel=null,i.isRefreshing=!1,i.diagnosticsOpen=!1,e.state.state===`unavailable`?(i.hostStatus=`error`,i.readError={code:`integration_unavailable`,message:e.state.detail||`移除完成后应用级接入状态不可用，请重新检查。`}):(i.hostStatus=`integration`,i.readError={code:`integration_required`,message:e.state.detail||`Refra 应用级接入已停用；如需继续使用请重新授权启用。`}),b(!0)}});async function S(){if(!a){i.catalogStatus=`idle`,i.availableAgents=[],i.catalogError=null;return}let e=++l;i.catalogStatus=`loading`,i.catalogError=null,b(!0);let t=await a.listAvailableAgents();e===l&&(t.ok?(i.catalogStatus=`ready`,i.availableAgents=t.value.agents.map(e=>({id:e.id,name:e.name,default:e.default})),i.catalogError=null,b(!0)):(i.catalogStatus=`error`,i.availableAgents=[],i.catalogError=t.error,b(!0)))}async function C(e){if(!a)return;let t=++d,n=await a.readMeeting(e);t===d&&i.panel?.state===`meeting`&&i.panel.meetingId===e&&n.ok&&(i.meetingHistory=n.value,b(!0))}async function ee(e,t){if(!a)return;let n=t!==void 0,r=i.statementsMeetingId===e;r||(Gn(i),i.statementsMeetingId=e);let o=++u;n?i.statementsLoadingMore=!0:i.statementsStatus===`ready`&&r||(i.statementsStatus=`loading`),i.statementsError=null,b(!0);let s=t===void 0?{meetingId:e}:{meetingId:e,after:t},c=await a.listStatements(s);if(o===u&&i.panel?.state===`meeting`&&i.panel.meetingId===e){if(i.statementsLoadingMore=!1,!c.ok)n||(i.statementsStatus=`error`),i.statementsError=c.error,b(!0);else{if(i.statementsStatus=`ready`,i.statementsError=null,i.statementsNextCursor=c.value.nextCursor,n){let e=new Set(i.statements.map(e=>e.statementId));for(let t of c.value.items)e.has(t.statementId)||(i.statements.push({...t}),e.add(t.statementId))}else i.statements=c.value.items.map(e=>({...e}));b(!0)}}}function te(e,t){if(!a||i.panel?.state!==`meeting`)return Promise.resolve();let n=i.panel.meetingId,r=t!==void 0&&t>0,o=i.statementTexts[e],s=o&&y.get(o);if(s)return s;let c={text:r&&o?o.text:``,suggestion:r&&o?o.suggestion:void 0,nextOffset:r&&o?o.nextOffset:null,loading:!0,statement:o?.statement,error:null};i.statementTexts[e]=c;let l=t===void 0?{meetingId:n,statementId:e}:{meetingId:n,statementId:e,offset:t},u=a.readStatement(l).then(t=>{if(y.delete(c),i.statementTexts[e]!==c||i.panel?.state!==`meeting`||i.panel.meetingId!==n)return;if(!t.ok){c.loading=!1,c.error=t.error,b(!0);return}let{text:a,nextOffset:o,suggestion:s,...l}=t.value;c.text=r?c.text+a:a,c.statement=l,s!==void 0&&(c.suggestion=s),c.nextOffset=o,c.loading=!1,c.error=null,b(!0)});return y.set(c,u),b(!0),u}async function w(e){if(!a)return!1;let t=e!==void 0,n=i.configProject??i.panel?.project??null,r=++f;t?i.historyLoadingMore=!0:i.historyListStatus!==`ready`&&(i.historyListStatus=`loading`),i.historyListError=null,b(!0);let o=e?{before:e}:{},s=await a.listHistory(o),c=i.configProject??i.panel?.project??null;if(r!==f||n&&c&&!zn(n,c))return!1;if(i.historyLoadingMore=!1,!s.ok)return t||(i.historyListStatus=`error`),i.historyListError=s.error,b(!0),!1;if(i.historyListStatus=`ready`,i.historyListError=null,i.historyNextCursor=s.value.nextCursor,t){let e=new Set(i.historyItems.map(e=>e.meetingId));for(let t of s.value.items)e.has(t.meetingId)||(i.historyItems.push({...t}),e.add(t.meetingId))}else i.historyItems=s.value.items.map(e=>({...e}));return b(!0),!0}async function ne(e){if(!a)return;let t=i.configProject??i.panel?.project??null,n=++p;i.selectedHistoryStatus=`loading`,i.selectedHistoryError=null,b(!0);let r=await a.readMeeting(e),o=i.configProject??i.panel?.project??null;n!==p||i.selectedHistoryMeetingId!==e||t&&o&&!zn(t,o)||(r.ok?(i.selectedHistoryDetail=r.value,i.selectedHistoryStatus=`ready`,i.selectedHistoryError=null,b(!0)):(i.selectedHistoryStatus=`error`,i.selectedHistoryError=r.error,b(!0)))}async function T(e,t){if(!a)return;let n=t!==void 0,r=i.configProject??i.panel?.project??null,o=++m;n?i.historyStatementsLoadingMore=!0:i.historyStatementsStatus!==`ready`&&(i.historyStatementsStatus=`loading`),i.historyStatementsError=null,b(!0);let s=t===void 0?{meetingId:e}:{meetingId:e,after:t},c=await a.listStatements(s),l=i.configProject??i.panel?.project??null;if(!(o!==m||i.selectedHistoryMeetingId!==e||r&&l&&!zn(r,l))){if(i.historyStatementsLoadingMore=!1,!c.ok)n||(i.historyStatementsStatus=`error`),i.historyStatementsError=c.error,b(!0);else{if(i.historyStatementsStatus=`ready`,i.historyStatementsError=null,i.historyStatementsNextCursor=c.value.nextCursor,n){let e=new Set(i.historyStatements.map(e=>e.statementId));for(let t of c.value.items)e.has(t.statementId)||(i.historyStatements.push({...t}),e.add(t.statementId))}else i.historyStatements=c.value.items.map(e=>({...e}));b(!0)}}}function re(e,t){if(!a||!i.selectedHistoryMeetingId)return Promise.resolve();let n=i.selectedHistoryMeetingId,r=t!==void 0&&t>0,o=i.historyStatementTexts[e],s=o&&y.get(o);if(s)return s;let c={text:r&&o?o.text:``,suggestion:r&&o?o.suggestion:void 0,nextOffset:r&&o?o.nextOffset:null,loading:!0,statement:o?.statement,error:null};i.historyStatementTexts[e]=c;let l=t===void 0?{meetingId:n,statementId:e}:{meetingId:n,statementId:e,offset:t},u=a.readStatement(l).then(t=>{if(y.delete(c),i.historyStatementTexts[e]!==c||i.selectedHistoryMeetingId!==n)return;if(!t.ok){c.loading=!1,c.error=t.error,b(!0);return}let{text:a,nextOffset:o,suggestion:s,...l}=t.value;c.text=r?c.text+a:a,c.statement=l,s!==void 0&&(c.suggestion=s),c.nextOffset=o,c.loading=!1,c.error=null,b(!0)});return y.set(c,u),b(!0),u}async function E(e,t=!1){let n=i.selectedHistoryMeetingId===e&&i.selectedHistoryDetail!==null;i.viewMode=`history`,i.historyDrawerOpen=t,n||(++p,++m,++g,Kn(i),i.selectedHistoryMeetingId=e,i.historyMeetingTab=`conclusion`),b(!0),await Promise.all([ne(e),T(e),O(e)]),i.selectedHistoryMeetingId===e&&await D(e,!0)}async function ie(e,t,n){if(!a)return;let r=n?i.historyFollowupDetails:i.followupDetails,o=r[t];if(o?.loading||o?.detail)return;r[t]={question:o?.question,loading:!0,error:null},b(!0);let s=await a.readFollowup({meetingId:e,requestId:t});if(!(n?i.selectedHistoryMeetingId===e:i.panel?.state===`meeting`&&i.panel.meetingId===e))return;let c=n?i.historyFollowupDetails:i.followupDetails;s.ok?(c[t]={detail:s.value,question:s.value.question,loading:!1,error:null},b(!0)):(c[t]={question:c[t]?.question,loading:!1,error:s.error},b(!0))}async function ae(e,t,n){let r=n?i.historyFollowupDetails:i.followupDetails,a=[...new Set(t)].filter(e=>e.length>0&&!r[e]?.detail&&!r[e]?.loading);a.length!==0&&await Promise.all(a.map(t=>ie(e,t,n)))}async function D(e,t){await ae(e,(t?i.historyStatements:i.statements).filter(e=>e.kind===`followup_answer`).map(e=>e.requestId),t)}async function oe(e,t){if(!a)return;let n=t!==void 0,r=++h;n?i.followupsLoadingMore=!0:i.followupsStatus!==`ready`&&(i.followupsStatus=`loading`),i.followupsError=null,b(!0);let o=t===void 0?{meetingId:e}:{meetingId:e,after:t},s=await a.listFollowups(o);if(r===h&&i.panel?.state===`meeting`&&i.panel.meetingId===e){if(i.followupsLoadingMore=!1,!s.ok)n||(i.followupsStatus=`error`),i.followupsError=s.error,b(!0);else{if(i.followupsStatus=`ready`,i.followupsError=null,i.followupsNextCursor=s.value.nextCursor,n){let e=new Set(i.followups.map(e=>e.requestId));for(let t of s.value.items)e.has(t.requestId)||(i.followups.push({...t}),e.add(t.requestId))}else i.followups=s.value.items.map(e=>({...e}));b(!0),await ae(e,s.value.items.map(e=>e.requestId),!1)}}}async function O(e,t){if(!a)return;let n=t!==void 0,r=++g;n?i.historyFollowupsLoadingMore=!0:i.historyFollowupsStatus!==`ready`&&(i.historyFollowupsStatus=`loading`),i.historyFollowupsError=null,b(!0);let o=t===void 0?{meetingId:e}:{meetingId:e,after:t},s=await a.listFollowups(o);if(r===g&&i.selectedHistoryMeetingId===e){if(i.historyFollowupsLoadingMore=!1,!s.ok)n||(i.historyFollowupsStatus=`error`),i.historyFollowupsError=s.error,b(!0);else{if(i.historyFollowupsStatus=`ready`,i.historyFollowupsError=null,i.historyFollowupsNextCursor=s.value.nextCursor,n){let e=new Set(i.historyFollowups.map(e=>e.requestId));for(let t of s.value.items)e.has(t.requestId)||(i.historyFollowups.push({...t}),e.add(t.requestId))}else i.historyFollowups=s.value.items.map(e=>({...e}));b(!0),await ae(e,s.value.items.map(e=>e.requestId),!0)}}}async function se(){if(!a||i.panel?.state!==`meeting`||i.panel.phase===`stopped`){++_,i.meetingFollowupCapability!==null&&(i.meetingFollowupCapability=null,b(!0));return}let e=i.panel,t=i.statements.find(t=>t.inputVersion===e.inputVersion),n=t?Mt(e.configuration.seats,t.seatId):e.configuration.seats[0]?.seatId??``;if(!t||!n)return;let r=++_,o=await a.followupCapability({meetingId:e.meetingId,inputVersion:e.inputVersion,referenceStatementId:t.statementId,targetSeatId:n});r===_&&i.panel?.state===`meeting`&&i.panel.meetingId===e.meetingId&&i.panel.inputVersion===e.inputVersion&&(o.ok?(i.meetingFollowupCapability=o.value,b(!0)):o.error.code!==`transport_error`&&o.error.code!==`invalid_response`&&o.error.code!==`contract_version_unsupported`?(i.meetingFollowupCapability={enabled:!1,reason:o.error.code},b(!0)):i.meetingFollowupCapability=null)}async function k(){let e=i.followupDraft;if(!a||!e||i.panel?.state!==`meeting`)return;let t=i.panel;if(!Nt(e,t.project.projectId,t.meetingId,t.inputVersion)){i.followupTargetCapability={enabled:!1,reason:`input_version_stale`},b(!0);return}let n=++v,r=await a.followupCapability({meetingId:e.scope.meetingId,inputVersion:e.scope.inputVersion,referenceStatementId:e.scope.referenceStatementId,targetSeatId:e.targetSeatId});n===v&&i.followupDraft&&i.followupDraft.requestId===e.requestId&&i.followupDraft.targetSeatId===e.targetSeatId&&(r.ok?(i.followupTargetCapability=r.value,b(!0)):r.error.code!==`transport_error`&&r.error.code!==`invalid_response`&&r.error.code!==`contract_version_unsupported`&&(i.followupTargetCapability={enabled:!1,reason:r.error.code},b(!0)))}async function ce(){if(i.panel?.state!==`meeting`){++u,++d,++h,++_,++v,(i.statementsMeetingId!==null||i.statements.length>0||i.meetingHistory!==null||i.followups.length>0||i.followupDraft!==null)&&(Gn(i),b(!0));return}let e=i.panel.meetingId,t=i.panel.phase===`consensus`||i.panel.phase===`disagreement`||i.panel.phase===`stopped`||i.panel.conclusion!==void 0;t||(++d,i.meetingHistory!==null&&(i.meetingHistory=null,b(!0))),await Promise.all([ee(e),oe(e),t?C(e):Promise.resolve()]),i.panel?.state===`meeting`&&i.panel.meetingId===e&&await Promise.all([D(e,!1),se(),i.followupDraft?.open?k():Promise.resolve()])}async function le(e,t,n){let r=i.panel;if(!r)return;let a=n===`meeting`&&r.state!==`meeting`;if(a&&(i.userPinnedSetup=!1,i.historyOpenedManually=!1),r.state===`meeting`){n!==`meeting`&&!i.historyOpenedManually&&i.viewMode===`history`&&(i.viewMode=`current`,i.historyDrawerOpen=!1,b(!0)),await w();return}if(await w(),e!==s||i.panel?.state===`meeting`)return;let o=i.historyItems[0];if(o){if(a&&!i.dirty)await E(o.meetingId,!1);else if(i.viewMode===`history`&&i.selectedHistoryMeetingId){if(t===`manual_reload`){let e=i.selectedHistoryMeetingId;await Promise.all([ne(e),T(e),O(e)]),i.selectedHistoryMeetingId===e&&await D(e,!0)}}else!i.dirty&&!i.userPinnedSetup&&i.viewMode===`current`&&await E(o.meetingId,!1)}}async function A(e){if(!a){i.hostStatus=`no_host`,i.isRefreshing=!1,b(!0);return}let t=++s;e!==`event_sync`&&(++c,i.saveStatus=`idle`),e!==`initial`&&(i.hostStatus===`ready`||i.hostStatus===`integration`)?i.isRefreshing=!0:(i.hostStatus=`loading`,i.isRefreshing=!1),e!==`event_sync`&&(i.readError=null),b(!0);let n=e===`initial`||e===`manual_reload`?S():Promise.resolve(),[r,o]=await Promise.all([a.readPanel(),a.readConfiguration()]);if(t!==s){await n;return}i.isRefreshing=!1;let l=r.ok?o.ok?null:o.error:r.error;if(l){if(i.readError=l,l.code===`integration_required`||l.code===`integration_unavailable`){let e=await x.syncFromBusinessFailure(l);if(t!==s){await n;return}++c,i.saveStatus=`idle`,i.hostStatus=e,b(!0),await n;return}i.hostStatus=`error`,b(!0),await n;return}if(!r.ok||!o.ok)return;let u=e===`event_sync`&&i.catalogStatus!==`ready`?S():Promise.resolve();if(!zn(r.value.project,o.value.project)){i.hostStatus=`error`,i.readError={code:`project_changed`,message:`面板状态与配置快照所属项目不一致，请重新读取。`},b(!0),await n;return}let d=i.configProject,h=i.configRevision,_=i.panel?.state??null,v=i.panel?.state===`meeting`?i.panel.meetingId:null,y=r.value.state===`meeting`?r.value.meetingId:null,C=d!==null&&zn(d,o.value.project);d!==null&&!C&&(++c,i.saveStatus=`idle`,++f,++p,++m,++g,qn(i)),i.hostStatus=`ready`,i.panel=r.value,i.readError=null,x.markBusinessReady(),v!==y&&(i.meetingTab=`discussion`,i.highlightedStatementId=null),e===`event_sync`&&i.dirty?(C&&h===o.value.revision||(i.remoteConfigNotice={revision:o.value.revision,projectChanged:!C}),b(!0),await Promise.all([n,u,ce(),le(t,e,_)])):(i.configProject=o.value.project,i.configRevision=o.value.revision,i.savedConfiguration=o.value.configuration?Ln(o.value.configuration):null,i.draft=Ln(o.value.configuration),i.maxRoundsInput=String(o.value.configuration?.maxDiscussionRounds??3),i.maxRoundsError=null,i.dirty=!1,i.remoteConfigNotice=null,i.saveStatus=`idle`,i.saveError=null,i.customRoleSeatIds={},i.expandedSeatId&&!i.draft.seats.some(e=>e.seatId===i.expandedSeatId)&&(i.expandedSeatId=null),b(!0),await Promise.all([n,u,ce(),le(t,e,_)]))}return{getState(){return i},async load(){await A(`initial`)},async reload(){await A(`manual_reload`)},async reloadCatalog(){await S()},async reloadStatements(){if(i.viewMode===`history`){if(i.selectedHistoryMeetingId){let e=i.selectedHistoryMeetingId;await T(e),i.selectedHistoryMeetingId===e&&await D(e,!0)}return}if(i.panel?.state!==`meeting`)return;let e=i.panel.meetingId;await ee(e),i.panel?.state===`meeting`&&i.panel.meetingId===e&&await D(e,!1)},async loadMoreStatements(){if(i.viewMode===`history`){if(!i.selectedHistoryMeetingId||i.historyStatementsLoadingMore||i.historyStatementsNextCursor===null)return;let e=i.selectedHistoryMeetingId;await T(e,i.historyStatementsNextCursor),i.selectedHistoryMeetingId===e&&await D(e,!0);return}if(i.panel?.state!==`meeting`||i.statementsLoadingMore||i.statementsNextCursor===null)return;let e=i.panel.meetingId;await ee(e,i.statementsNextCursor),i.panel?.state===`meeting`&&i.panel.meetingId===e&&await D(e,!1)},async toggleStatementExpanded(e){if(i.viewMode===`history`){let t=!i.historyExpandedStatements[e];if(i.historyExpandedStatements[e]=t,b(!0),t){let t=i.historyStatementTexts[e];(!t||t.error&&!t.text)&&await re(e)}return}let t=!i.expandedStatements[e];if(i.expandedStatements[e]=t,b(!0),t){let t=i.statementTexts[e];(!t||t.error&&!t.text)&&await te(e)}},async loadStatementMoreText(e){if(i.viewMode===`history`){let t=i.historyStatementTexts[e];if(!t||t.error&&!t.text){await re(e);return}t.nextOffset!==null&&await re(e,t.nextOffset);return}let t=i.statementTexts[e];t?t.error&&!t.text?await te(e):t.nextOffset!==null&&await te(e,t.nextOffset):await te(e)},async toggleHistory(){a&&i.hostStatus===`ready`&&(i.viewMode===`history`?(i.viewMode=`current`,i.historyDrawerOpen=!1,i.historyOpenedManually=!1,i.panel?.state!==`meeting`&&(i.userPinnedSetup=!0),b(!0)):(i.viewMode=`history`,i.historyOpenedManually=!0,i.historyDrawerOpen=!0,b(!0),(i.historyListStatus===`idle`||i.historyListStatus===`error`)&&await w(),i.viewMode===`history`&&!i.selectedHistoryMeetingId&&i.historyItems.length>0&&await E(i.historyItems[0].meetingId,!0)))},toggleHistoryDrawer(e){let t=e===void 0?!i.historyDrawerOpen:e;i.historyDrawerOpen!==t&&(i.historyDrawerOpen=t,b(!0))},async openRecentHistory(){if(!a||i.hostStatus!==`ready`||(i.viewMode=`history`,i.historyOpenedManually=!0,i.historyDrawerOpen=!1,b(!0),i.historyItems.length===0&&await w(),i.viewMode!==`history`))return;let e=i.historyItems[0];e?await E(e.meetingId,!1):(i.historyDrawerOpen=!0,b(!0))},returnToCurrent(){i.viewMode=`current`,i.historyDrawerOpen=!1,i.historyOpenedManually=!1,i.panel?.state!==`meeting`&&(i.userPinnedSetup=!0),b(!0)},async reloadHistoryList(){await w()},async loadMoreHistory(){i.historyLoadingMore||i.historyNextCursor===null||await w(i.historyNextCursor)},async selectHistoryMeeting(e){e&&(i.historyOpenedManually=!0,await E(e,!1))},async reloadSelectedHistory(){if(!i.selectedHistoryMeetingId)return;let e=i.selectedHistoryMeetingId;await Promise.all([ne(e),T(e),O(e)]),i.selectedHistoryMeetingId===e&&await D(e,!0)},setMeetingTab(e){if(i.viewMode===`history`){if(i.historyMeetingTab===e)return;i.historyMeetingTab=e,b(!0)}else i.meetingTab!==e&&(i.meetingTab=e,b(!0))},async locateStatement(e){if(i.viewMode===`history`){if(!i.selectedHistoryMeetingId)return;if(i.historyMeetingTab=`discussion`,i.historyHighlightedStatementId=e,i.historyLocatedStatement=i.historyStatements.some(t=>t.statementId===e)?null:e,i.historyLocatedStatement===null){b(!0);return}i.historyExpandedStatements[e]=!0,b(!0);let t=i.historyStatementTexts[e];(!t||t.loading||t.error&&!t.text)&&await re(e);return}if(i.panel?.state!==`meeting`)return;if(i.meetingTab=`discussion`,i.highlightedStatementId=e,i.locatedStatement=i.statements.some(t=>t.statementId===e)?null:e,i.locatedStatement===null){b(!0);return}i.expandedStatements[e]=!0,b(!0);let t=i.statementTexts[e];(!t||t.loading||t.error&&!t.text)&&await te(e)},dismissLocatedStatement(){if(i.viewMode===`history`){if(!i.historyLocatedStatement)return;i.historyLocatedStatement=null,b(!0)}else i.locatedStatement&&(i.locatedStatement=null,b(!0))},clearHighlight(){if(i.viewMode===`history`){if(i.historyHighlightedStatementId===null)return;i.historyHighlightedStatementId=null,b(!1)}else i.highlightedStatementId!==null&&(i.highlightedStatementId=null,b(!1))},async openFollowupComposer(e){if(i.viewMode!==`current`||i.panel?.state!==`meeting`||i.panel.phase===`stopped`)return;let t=i.panel,n=i.statements.find(t=>t.statementId===e)??i.statementTexts[e]?.statement;if(!n||n.inputVersion!==t.inputVersion)return;if(i.followupDraft?.submitting||i.followupDraft?.submitError?.retrySameRequest){i.followupDraft={...i.followupDraft,open:!0},b(!0);return}if(Pt(i.followupDraft)&&i.followupDraft.scope.referenceStatementId!==e){i.followupDraft={...i.followupDraft,open:!0,pendingSwitchStatementId:e},b(!0);return}if(i.followupDraft&&i.followupDraft.scope.referenceStatementId===e&&Nt(i.followupDraft,t.project.projectId,t.meetingId,t.inputVersion)){i.followupDraft={...i.followupDraft,open:!0,pendingSwitchStatementId:null},b(!0),await k();return}let r=Mt(t.configuration.seats,n.seatId);i.followupTargetCapability=null,i.followupDraft=Ft({projectId:t.project.projectId,meetingId:t.meetingId,inputVersion:t.inputVersion,referenceStatementId:e},r),b(!0),await k()},async confirmSwitchFollowup(){if(i.followupDraft?.submitting||i.followupDraft?.submitError?.retrySameRequest)return;let e=i.followupDraft?.pendingSwitchStatementId;if(!e||i.panel?.state!==`meeting`)return;let t=i.panel,n=i.statements.find(t=>t.statementId===e)??i.statementTexts[e]?.statement;if(!n)return;let r=Mt(t.configuration.seats,n.seatId);i.followupTargetCapability=null,i.followupDraft=Ft({projectId:t.project.projectId,meetingId:t.meetingId,inputVersion:t.inputVersion,referenceStatementId:e},r),b(!0),await k()},cancelSwitchFollowup(){i.followupDraft&&i.followupDraft.pendingSwitchStatementId&&(i.followupDraft={...i.followupDraft,pendingSwitchStatementId:null},b(!0))},collapseFollowupComposer(){i.followupDraft&&!i.followupDraft.submitting&&(Pt(i.followupDraft)?(i.followupDraft={...i.followupDraft,open:!1,pendingSwitchStatementId:null},b(!0)):(i.followupDraft=null,i.followupTargetCapability=null,b(!0)))},async resumeFollowupDraft(){i.followupDraft&&(i.followupDraft={...i.followupDraft,open:!0,pendingSwitchStatementId:null},b(!0),await k())},cancelFollowupComposer(){!i.followupDraft||i.followupDraft.submitting||i.followupDraft.submitError?.retrySameRequest||(++v,i.followupDraft=null,i.followupTargetCapability=null,b(!0))},async setFollowupTargetSeat(e){!i.followupDraft||i.followupDraft.submitting||i.followupDraft.submitError?.retrySameRequest||i.panel?.state===`meeting`&&i.panel.configuration.seats.some(t=>t.seatId===e)&&(i.followupDraft={...i.followupDraft,targetSeatId:e,submitError:null},i.followupTargetCapability=null,b(!0),await k())},setFollowupQuestion(e){!i.followupDraft||i.followupDraft.submitting||i.followupDraft.submitError?.retrySameRequest||(i.followupDraft={...i.followupDraft,question:e,submitError:null},b(!1))},async submitFollowup(){let e=i.followupDraft;if(!a||!e||e.submitting)return!1;if(i.viewMode!==`current`||i.panel?.state!==`meeting`)return i.followupDraft={...e,submitError:{code:`meeting_closed`,message:I(`meeting_closed`),retrySameRequest:!1}},b(!0),!1;let t=i.panel;if(!Nt(e,t.project.projectId,t.meetingId,t.inputVersion))return i.followupDraft={...e,submitError:{code:`input_version_stale`,message:I(`input_version_stale`),retrySameRequest:!1}},b(!0),!1;if(e.question.trim().length===0)return i.followupDraft={...e,submitError:{code:`invalid_input`,message:`请输入具体的追问内容。`,retrySameRequest:!1}},b(!0),!1;if(e.question.length>2e3)return i.followupDraft={...e,submitError:{code:`invalid_input`,message:`追问正文最多 ${r} 个字符，请精简后再提交。`,retrySameRequest:!1}},b(!0),!1;if(!e.submitError?.retrySameRequest&&i.followupTargetCapability&&!i.followupTargetCapability.enabled)return i.followupDraft={...e,submitError:{code:i.followupTargetCapability.reason,message:I(i.followupTargetCapability.reason),retrySameRequest:!1}},b(!0),!1;let n={meetingId:e.scope.meetingId,inputVersion:e.scope.inputVersion,referenceStatementId:e.scope.referenceStatementId,targetSeatId:e.targetSeatId,requestId:e.requestId,question:e.question};i.followupDraft={...e,submitting:!0,submitError:null},b(!0);let o=await a.submitFollowup(n);if(!i.followupDraft||i.followupDraft.requestId!==n.requestId)return!1;if(!o.ok){let e=o.error.code===`transport_error`||o.error.code===`receipt_pending`||o.error.code===`followup_timeout`;return i.followupDraft={...i.followupDraft,submitting:!1,submitError:{code:o.error.code,message:I(o.error.code,o.error.message),retrySameRequest:e}},b(!0),!1}return i.followupDetails[o.value.requestId]={question:n.question,loading:!1,error:null},i.followupDraft=null,i.followupTargetCapability=null,b(!0),await oe(n.meetingId),!0},async reloadFollowups(){i.viewMode===`history`?i.selectedHistoryMeetingId&&await O(i.selectedHistoryMeetingId):i.panel?.state===`meeting`&&await oe(i.panel.meetingId)},async loadMoreFollowups(){if(i.viewMode===`history`){if(!i.selectedHistoryMeetingId||i.historyFollowupsLoadingMore||i.historyFollowupsNextCursor===null)return;await O(i.selectedHistoryMeetingId,i.historyFollowupsNextCursor)}else i.panel?.state!==`meeting`||i.followupsLoadingMore||i.followupsNextCursor===null||await oe(i.panel.meetingId,i.followupsNextCursor)},async handlePanelChanged(e){if(!a||i.integration.busy===`applying`||i.integration.busy===`removing`)return;let t=i.panel?.project.projectId??i.configProject?.projectId;t&&e.projectId!==t||await A(`event_sync`)},subscribeEvents(){return a?a.subscribePanelChanged(e=>{if(i.integration.busy===`applying`||i.integration.busy===`removing`)return;let t=i.panel?.project.projectId??i.configProject?.projectId;t&&e.projectId!==t||A(`event_sync`).catch(()=>{})}):{dispose(){}}},toggleDiagnostics(){i.diagnosticsOpen=!i.diagnosticsOpen,b(!0)},toggleAgentPicker(e){let t=e===void 0?!i.agentPickerOpen:e;i.agentPickerOpen=t,b(!0)},toggleSeatEditor(e){i.expandedSeatId=i.expandedSeatId===e?null:e,b(!0)},setTopic(e){i.draft.topic=e,i.dirty=J(i),i.saveError=q(i.saveError,e=>e===`topic`),(i.saveStatus===`saved`||i.saveStatus===`error`&&!i.saveError)&&(i.saveStatus=`idle`),b(!1)},setConstraints(e){i.draft.constraints=e,i.dirty=J(i),i.saveError=q(i.saveError,e=>e===`constraints`),(i.saveStatus===`saved`||i.saveStatus===`error`&&!i.saveError)&&(i.saveStatus=`idle`),b(!1)},setMaxDiscussionRounds(e){i.maxRoundsInput=e;let t=vt(e);t.ok?(i.draft.maxDiscussionRounds=t.value,i.maxRoundsError=null):i.maxRoundsError=t.message,i.dirty=J(i),i.saveError=q(i.saveError,e=>e===`maxDiscussionRounds`),(i.saveStatus===`saved`||i.saveStatus===`error`&&!i.saveError)&&(i.saveStatus=`idle`),b(!1)},addSeatFromAgent(e){if(i.catalogStatus!==`ready`)return null;let t=Wn(i.availableAgents,e);if(!t||i.draft.seats.length>=12)return null;let n={seatId:Ue(t.id,i.draft.seats.map(e=>e.seatId)),displayName:We(t.name,i.draft.seats.map(e=>e.displayName)),agent:t.id,role:Le.roleText};return i.draft.seats.push(n),i.draft.seats.length>=12&&(i.agentPickerOpen=!1),i.dirty=J(i),i.saveError=q(i.saveError,e=>e===`seats`),(i.saveStatus===`saved`||i.saveStatus===`error`&&!i.saveError)&&(i.saveStatus=`idle`),b(!0),n},removeSeat(e){let t=i.draft.seats[e];t&&(i.draft.seats.splice(e,1),delete i.customRoleSeatIds[t.seatId],i.expandedSeatId===t.seatId&&(i.expandedSeatId=null),i.dirty=J(i),i.saveError=q(i.saveError,e=>e===`seats`||e.startsWith(`seats[`)),(i.saveStatus===`saved`||i.saveStatus===`error`&&!i.saveError)&&(i.saveStatus=`idle`),b(!0))},setSeatField(e,t,n){let r=i.draft.seats[e];if(!r)return;if(t===`agent`){if(!n.trim())return;r.agent=n}else r[t]=n,t===`role`&&ze(n)===`custom`&&(i.customRoleSeatIds[r.seatId]=!0);i.dirty=J(i);let a=`seats[${e}].${t}`;i.saveError=q(i.saveError,e=>e===a),(i.saveStatus===`saved`||i.saveStatus===`error`&&!i.saveError)&&(i.saveStatus=`idle`),b(t===`agent`)},selectSeatRolePreset(e,t){let n=i.draft.seats[e];if(!n)return;if(t===`custom`){i.customRoleSeatIds[n.seatId]=!0,b(!0);return}let r=Re(t);r&&(delete i.customRoleSeatIds[n.seatId],n.role=r.roleText,i.dirty=J(i),i.saveError=q(i.saveError,t=>t===`seats[${e}].role`),(i.saveStatus===`saved`||i.saveStatus===`error`&&!i.saveError)&&(i.saveStatus=`idle`),b(!0))},discardLocalEdits(){i.draft=Ln(i.savedConfiguration),i.maxRoundsInput=String(i.savedConfiguration?.maxDiscussionRounds??3),i.maxRoundsError=null,i.dirty=!1,i.agentPickerOpen=!1,i.customRoleSeatIds={},i.expandedSeatId&&!i.draft.seats.some(e=>e.seatId===i.expandedSeatId)&&(i.expandedSeatId=null),i.remoteConfigNotice=null,i.saveError=null,i.saveStatus=`idle`,b(!0)},async save(){if(!a||i.hostStatus!==`ready`||!i.configProject||i.configRevision===null||i.saveStatus===`saving`)return!1;let e=vt(i.maxRoundsInput);if(!e.ok)return i.maxRoundsError=e.message,i.dirty=!0,i.saveStatus=`error`,i.saveError={code:`invalid_input`,message:`请按标红提示修正后再保存。`,fields:[{field:`maxDiscussionRounds`,code:`invalid`,message:e.message}]},b(!0),!1;let t={...Ln(i.draft),maxDiscussionRounds:e.value},n={project:{hostId:i.configProject.hostId,projectId:i.configProject.projectId,workspaceId:i.configProject.workspaceId},expectedRevision:i.configRevision,configuration:t},r=++c;i.saveStatus=`saving`,i.saveError=null,b(!0);let o=await a.saveConfiguration(n);if(r!==c)return!1;if(!o.ok){i.saveStatus=`error`,i.saveError=o.error;let e=Un(o.error.fields);if(e.length>0){let t=i.draft.seats[e[0]];t&&(i.expandedSeatId=t.seatId)}return b(!0),!1}return i.configRevision=o.value.revision,i.draft.maxDiscussionRounds=e.value,i.maxRoundsInput=String(e.value),i.maxRoundsError=null,i.savedConfiguration=Ln(t),i.dirty=J(i),(!i.remoteConfigNotice||i.remoteConfigNotice.revision<=o.value.revision)&&(i.remoteConfigNotice=null),i.saveStatus=`saved`,i.saveError=null,b(!0),!0},async planInstallIntegration(){return await x.planInstall()},async applyInstallIntegration(){return await x.applyInstall()},async planRemoveIntegration(){return await x.planRemove()},async applyRemoveIntegration(){return await x.applyRemove()},cancelIntegrationPlan(){x.cancelPlan()},dismissIntegrationRemoval(){x.dismissRemoval()}}}function Y(e,t=``){return`<svg class="icon ${t}" aria-hidden="true"><use href="#i-${e}"/></svg>`}function Xn(e,t,n=!1){let r=He(e);return`<span class="agent-badge${n?` is-sm`:``}" aria-hidden="true" title="${K(t)}"><svg class="agent-icon"><use href="#${r}"/></svg></span>`}function X(e,t){let n=Hn(e,t);return n.length===0?``:n.map(e=>`<span class="field-error-msg" role="alert">${K(e.message)}</span>`).join(``)}function Zn(e,t){if(!e.diagnosticsOpen)return``;let n=[];if(e.configProject&&(n.push(`<dt>项目</dt><dd><code>${K(e.configProject.projectId)}</code></dd>`),n.push(`<dt>工作区</dt><dd><code>${K(e.configProject.workspaceId)}</code></dd>`)),e.configRevision!==null&&n.push(`<dt>配置版本</dt><dd><code>v${e.configRevision}</code></dd>`),e.panel){let t=e.panel.state===`unbound`?`unbound (${e.panel.reason})`:e.panel.state===`empty`?`empty (binding: ${e.panel.binding})`:`meeting (${e.panel.phase}, binding: ${e.panel.binding})`;if(n.push(`<dt>面板状态</dt><dd><code>${K(t)}</code></dd>`),e.panel.state===`meeting`){if(n.push(`<dt>会议 ID</dt><dd><code>${K(e.panel.meetingId)}</code></dd>`),n.push(`<dt>会议版本</dt><dd><code>input v${e.panel.inputVersion} / config v${e.panel.configurationRevision}</code></dd>`),n.push(`<dt>进度计数</dt><dd><code>dispatched=${e.panel.dispatchedCount}, answered=${e.panel.answeredCount}</code></dd>`),e.panel.configuration.maxDiscussionRounds!==void 0&&n.push(`<dt>轮数上限</dt><dd><code>maxDiscussionRounds=${e.panel.configuration.maxDiscussionRounds}</code></dd>`),e.panel.budget&&n.push(`<dt>首轮预算</dt><dd><code>reserved=${e.panel.budget.reservedCount}/${e.panel.budget.callLimit}, concurrency=${e.panel.budget.concurrencyLimit}</code></dd>`),e.panel.discussion){let t=e.panel.discussion,r=St(t);n.push(`<dt>交叉轮次</dt><dd><code>round=${t.roundNumber} (${K(t.roundId)}), candidate=${K(t.candidate.candidateId)}#r${t.candidate.revision}, budget=${t.reservedCount}/${r} (alloc=${t.allocatedCallLimit??0}, add=${t.additionalCallLimit})</code></dd>`)}if(e.panel.conclusion){let t=e.panel.conclusion;n.push(`<dt>收口结果</dt><dd><code>outcome=${t.outcome}, candidate=${K(t.candidateId)}#r${t.candidateRevision}, statements=${t.statementIds.length}</code></dd>`)}if(e.followups.length>0||e.followupDraft){let t=e.followups.filter(Et).length;n.push(`<dt>定向追问</dt><dd><code>total=${e.followups.length}, pending=${t}${e.followupDraft?`, draftReq=${K(e.followupDraft.requestId)}`:``}</code></dd>`)}e.panel.seatProgress.length>0&&n.push(`<dt>席位原态</dt><dd><code>${K(e.panel.seatProgress.map(e=>`${e.seatId}:${e.status}`).join(`, `))}</code></dd>`)}}n.push(`<dt>历史列表</dt><dd><code>${K(e.historyListStatus)} (${e.historyItems.length}${e.historyNextCursor?`+`:``})</code></dd>`),e.viewMode===`history`&&e.selectedHistoryMeetingId&&n.push(`<dt>回看会议</dt><dd><code>${K(e.selectedHistoryMeetingId)}${e.selectedHistoryDetail?` (${e.selectedHistoryDetail.phase}, closedAt=${String(e.selectedHistoryDetail.closedAt)})`:``}</code></dd>`),n.push(`<dt>Agent 目录</dt><dd><code>${K(e.catalogStatus)}${e.catalogStatus===`ready`?` (${e.availableAgents.length})`:``}</code></dd>`),e.integration.status&&n.push(`<dt>应用级接入</dt><dd><code>${K(e.integration.status.state)} (${K(e.integration.status.mode)})</code></dd>`),n.push(`<dt>共享合同</dt><dd><code>v1</code></dd>`);let r=e.hostStatus===`ready`?Pn({integration:e.integration,nowMs:t}):``;return`<section class="diagnostics-drawer" id="diagnostics-drawer" aria-label="设置与诊断信息">
    <div class="diagnostics-head">
      <span>设置与诊断</span>
      <button type="button" class="orca-icon-btn" data-action="toggle-diagnostics" aria-label="关闭设置与诊断">
        ${Y(`close`)}
      </button>
    </div>
    <dl class="kv-grid">${n.join(``)}</dl>
    ${r}
  </section>`}function Qn(){return`<div class="plugin-state-view">
    <section class="orca-callout is-warn" role="alert">
      <div class="callout-title">${Y(`alert`)}<span>请在 Orca 中打开此插件</span></div>
      <p>当前未检测到 Orca 宿主环境，无法读取项目状态与可用 Agent。</p>
    </section>
  </div>`}function $n(){return`<div class="plugin-state-view">
    <section class="orca-callout is-info" role="status" aria-live="polite">
      <div class="callout-title">${Y(`refra`)}<span>正在读取 Refra 配置…</span></div>
      <p>正在连接当前工作区并加载可用 Agent。</p>
    </section>
  </div>`}function er(e,t,n){let r=Jn(e.code),i=n?.integration.lastRemoval?jn(n.integration.lastRemoval):``,a=e.code===`integration_unavailable`&&n?.integration.status?.detail&&n.integration.status.detail!==e.message?`<p class="integration-backend-detail">${K(n.integration.status.detail)}</p>`:``;return`<div class="plugin-state-view">
    ${i}
    <section class="orca-callout is-error" role="alert">
      <div class="callout-title">${Y(`alert`)}<span>读取失败</span></div>
      <p>${K(e.message)}</p>
      ${a}
      <p class="callout-note">${K(r)}${t?`（未保存的本地内容已保留）`:``}</p>
      <div class="callout-actions">
        <button type="button" class="orca-btn orca-btn-outline" data-action="reload">
          ${Y(`refresh`)}<span>重试</span>
        </button>
      </div>
    </section>
  </div>`}function tr(e){if(!e.configProject)return``;let t=e.savedConfiguration!==null,n=e.dirty?`未保存更改`:t?`已保存`:`尚未保存`;return`<section class="workspace-strip" aria-label="当前工作区">
    <strong class="workspace-name">${K(e.configProject.workspaceName)}</strong>
    <span class="dirty-badge ${e.dirty?`is-dirty`:``}" id="dirty-indicator">${n}</span>
  </section>`}function nr(e){if(!e)return``;let t=e.projectChanged?`工作区已切换，本地草稿暂未覆盖；请重新读取以对齐当前项目。`:`配置已在外部更新，本地草稿已保留；请重新读取后再决定是否保存。`;return`<section class="orca-callout is-warn" id="remote-sync-banner" role="status">
    <div class="callout-title">${Y(`alert`)}<span>配置已变更</span></div>
    <p>${K(t)}</p>
    <div class="callout-actions">
      <button type="button" class="orca-btn orca-btn-outline" data-action="reload">
        ${Y(`refresh`)}<span>重新读取</span>
      </button>
    </div>
  </section>`}function rr(e){let t=e.panel;return t?t.state===`unbound`?t.reason===`host_binding_expired`?`<section class="orca-callout is-warn" role="alert">
        <div class="callout-title">${Y(`alert`)}<span>原主持会话已过期</span></div>
        <p>原终端主持会话已失效，系统不会静默沿用旧会话。请在原终端重新确认后再刷新。</p>
      </section>`:t.reason===`host_binding_unverified`?`<section class="orca-callout is-warn" role="alert">
        <div class="callout-title">${Y(`alert`)}<span>原主持状态待核验</span></div>
        <p>暂时无法确认原终端主持状态，请在原终端核对后再刷新。</p>
      </section>`:`<section class="waiting-strip" role="status">
      <div class="waiting-strip-title">${Y(`refra`)}<span>等待原主持发起会议</span></div>
      <p>保存配置后，在原主持对话中确认开会。</p>
    </section>`:t.state===`empty`?`<section class="waiting-strip" role="status">
      <div class="waiting-strip-title">${Y(`refra`)}<span>等待原主持发起会议</span></div>
      <p>保存配置后，在原主持对话中确认开会。</p>
    </section>`:``:``}function ir(e){if(!e.agentPickerOpen)return``;if(e.catalogStatus===`loading`)return`<div class="agent-picker" id="agent-picker" role="region" aria-label="选择 Agent">
      <div class="agent-picker-head">
        <span>选择要加入会议的 Agent</span>
        <button type="button" class="orca-icon-btn" data-action="close-agent-picker" aria-label="关闭选择列表">${Y(`close`)}</button>
      </div>
      <p class="picker-status-text">正在读取 Orca 可用 Agent…</p>
    </div>`;if(e.catalogStatus===`error`)return`<div class="agent-picker is-error" id="agent-picker" role="alert">
      <div class="agent-picker-head">
        <span>无法读取可用 Agent</span>
        <button type="button" class="orca-icon-btn" data-action="close-agent-picker" aria-label="关闭选择列表">${Y(`close`)}</button>
      </div>
      <p class="picker-status-text">${K(e.catalogError?.message??`暂时无法获取 Orca 可用 Agent 列表。`)}</p>
      <div class="picker-actions">
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-catalog">
          ${Y(`refresh`)}<span>重试加载</span>
        </button>
      </div>
    </div>`;if(e.availableAgents.length===0)return`<div class="agent-picker" id="agent-picker" role="status">
      <div class="agent-picker-head">
        <span>选择要加入会议的 Agent</span>
        <button type="button" class="orca-icon-btn" data-action="close-agent-picker" aria-label="关闭选择列表">${Y(`close`)}</button>
      </div>
      <p class="picker-status-text">当前 Orca 未提供可用 Agent，请先在 Orca 中启用或配置 Agent 后重试。</p>
      <div class="picker-actions">
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-catalog">
          ${Y(`refresh`)}<span>重新检查</span>
        </button>
      </div>
    </div>`;let t=new Map;for(let n of e.draft.seats)t.set(n.agent,(t.get(n.agent)??0)+1);return`<div class="agent-picker" id="agent-picker" role="region" aria-label="选择 Agent">
    <div class="agent-picker-head">
      <span>点选可连续添加多席位（Esc 收起）</span>
      <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="close-agent-picker" aria-label="关闭选择列表">完成</button>
    </div>
    <div class="agent-picker-grid">
      ${e.availableAgents.map(e=>{let n=t.get(e.id)??0,r=n>0?`<span class="agent-count-pill" aria-label="已添加 ${n} 席">${n}</span>`:e.default?`<span class="agent-default-tag">默认</span>`:``;return`<button type="button" class="agent-option-btn" data-action="pick-agent" data-agent-id="${K(e.id)}">
            ${Xn(e.id,e.name)}
            <span class="agent-option-name">${K(e.name)}</span>
            ${r}
          </button>`}).join(``)}
    </div>
  </div>`}function ar(e,t,n){let r=e.saveError?.fields,i=`seats[${n}].displayName`,a=`seats[${n}].agent`,o=`seats[${n}].role`,s=X(r,i),c=X(r,a),l=X(r,o),u=!!(s||c||l),d=e.saveStatus===`saving`,f=e.expandedSeatId===t.seatId||u,p=Wn(e.availableAgents,t.agent),m=p?p.name:t.agent,h=e.catalogStatus===`ready`&&p===void 0,g=Be(t.role),_=e.customRoleSeatIds[t.seatId]?`custom`:g.presetId,v=_===`custom`||!!l,y=t.displayName.trim()!==``&&t.displayName.trim()!==m,b=[...h||e.catalogStatus!==`ready`?[`<option value="${K(t.agent)}" selected>${K(m)}${h?`（当前不可用）`:``}</option>`]:[],...e.availableAgents.map(e=>`<option value="${K(e.id)}" ${t.agent===e.id?`selected`:``}>${K(e.name)}${e.default?` · 默认`:``}</option>`)].join(``),x=f?`<div class="seat-editor" data-seat-editor="${K(t.seatId)}">
        <div class="seat-editor-row">
          <label class="seat-field">
            <span>席位名称</span>
            <input class="orca-input ${s?`is-invalid`:``}" type="text" data-seat-index="${n}" data-seat-field="displayName" name="${i}" value="${K(t.displayName)}" placeholder="输入席位名称" aria-invalid="${String(!!s)}" ${d?`disabled`:``}>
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
            ${Ie.map(e=>`<button type="button" class="role-chip ${_===e.id?`is-active`:``}" data-action="select-role-preset" data-seat-index="${n}" data-preset-id="${e.id}" aria-pressed="${String(_===e.id)}" ${d?`disabled`:``}>${K(e.label)}</button>`).join(``)}
            <button type="button" class="role-chip ${_===`custom`?`is-active`:``}" data-action="select-role-preset" data-seat-index="${n}" data-preset-id="custom" aria-pressed="${String(_===`custom`)}" ${d?`disabled`:``}>自定义</button>
          </div>
          ${v?`<textarea class="orca-textarea seat-role-textarea ${l?`is-invalid`:``}" data-seat-index="${n}" data-seat-field="role" name="${o}" rows="2" placeholder="描述该席位的审查视角或分工职责" aria-label="自定义职责说明" aria-invalid="${String(!!l)}" ${d?`disabled`:``}>${K(t.role)}</textarea>`:`<p class="role-preset-preview">${K(t.role)}</p>`}
          <span class="field-error-slot" data-error-for="${o}">${l}</span>
        </div>

        <div class="seat-editor-foot">
          <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="toggle-seat-editor" data-seat-id="${K(t.seatId)}">
            ${Y(`check`)}<span>收起</span>
          </button>
        </div>
      </div>`:``;return`<div class="seat-item ${f?`is-expanded`:``} ${u?`has-error`:``}" data-seat-id="${K(t.seatId)}" data-seat-index="${n}">
    <div class="seat-row-main">
      <button type="button" class="seat-row-trigger" data-action="toggle-seat-editor" data-seat-id="${K(t.seatId)}" aria-label="${f?`收起席位编辑`:`编辑席位`} ${K(t.displayName||m)}" title="${f?`收起编辑`:`点击编辑名称与角色`}" aria-expanded="${String(f)}" ${d?`disabled`:``}>
        <div class="seat-row-identity">
          ${Xn(t.agent,m)}
          <div class="seat-row-text">
            <div class="seat-row-title-line">
              <span class="seat-row-name">${K(t.displayName||m)}</span>
              <span class="seat-role-badge ${g.presetId===`custom`?`is-custom`:``}">${K(g.badgeLabel)}</span>
              ${h?`<span class="seat-warn-badge">当前不可用</span>`:``}
            </div>
            ${y||g.previewText?`<div class="seat-row-sub">${y?`<span>${K(m)}</span>`:``}${y&&g.previewText?`<span class="stat-sep">·</span>`:``}${g.previewText?`<span class="seat-role-snippet">${K(g.previewText)}</span>`:``}</div>`:``}
          </div>
        </div>
        ${Y(`chevron`,`seat-row-chevron ${f?`is-rotated`:``}`)}
      </button>
      <div class="seat-trash-wrap">
        <button type="button" class="orca-icon-btn is-danger" data-action="remove-seat" data-seat-index="${n}" aria-label="删除席位 ${K(t.displayName||m)}" title="删除席位" ${d?`disabled`:``}>
          ${Y(`trash`)}
        </button>
      </div>
    </div>
    ${x}
  </div>`}function or(e){let t=e.saveError?.fields,n=X(t,`topic`),r=X(t,`constraints`),i=X(t,`maxDiscussionRounds`)||(e.maxRoundsError?`<span class="field-error-msg" role="alert">${K(e.maxRoundsError)}</span>`:``),a=X(t,`seats`),o=e.saveStatus===`saving`,s=e.saveError?.code===`revision_conflict`||e.saveError?.code===`project_changed`||e.saveError?.code===`transport_error`||e.saveError?.code===`receipt_pending`,c=e.saveError?.code===`agent_catalog_unavailable`,l=e.saveStatus===`error`&&e.saveError?`<div class="orca-callout is-error" id="save-error-banner" role="alert">
          <div class="callout-title">${Y(`alert`)}<span>保存失败</span></div>
          <p>${K(e.saveError.message)}</p>
          <p class="callout-note">${K(Jn(e.saveError.code))}</p>
          ${s?`<div class="callout-actions">
                  <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload">
                    ${Y(`refresh`)}<span>重新读取</span>
                  </button>
                </div>`:c?`<div class="callout-actions">
                    <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-catalog">
                      ${Y(`refresh`)}<span>重试加载 Agent 目录</span>
                    </button>
                  </div>`:``}
        </div>`:``,u=e.catalogStatus===`error`&&!e.agentPickerOpen?`<div class="catalog-inline-alert" role="alert">
          <span>${Y(`alert`)}<span>可用 Agent 目录加载失败</span></span>
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-catalog">
            ${Y(`refresh`)}<span>重试</span>
          </button>
        </div>`:``,d=e.draft.seats.length===0?`<div class="empty-seats-box">
          <p>还没有会议席位，点击“添加席位”选择 Orca 可用 Agent。</p>
        </div>`:`<div class="seat-list">${e.draft.seats.map((t,n)=>ar(e,t,n)).join(``)}</div>`,f=e.draft.constraints.length>0||!!r;return`<form class="setup-form" id="config-form" novalidate>
    ${l}

    <div class="field-group">
      <label class="field-label" for="config-topic">议题</label>
      <textarea class="orca-textarea ${n?`is-invalid`:``}" id="config-topic" name="topic" rows="2" placeholder="输入本次会议要讨论的问题" aria-invalid="${String(!!n)}" ${o?`disabled`:``}>${K(e.draft.topic)}</textarea>
      <span class="field-error-slot" data-error-for="topic">${n}</span>
    </div>

    <details class="constraints-fold" data-fold-id="setup-constraints" ${f?`open`:``}>
      <summary>
        <span class="disclosure-summary-left">${Y(`chevron`,`disclosure-chevron`)}<span>补充约束</span></span>
        <span class="agent-default-tag">选填</span>
      </summary>
      <div class="field-group constraints-fold-body">
        <textarea class="orca-textarea ${r?`is-invalid`:``}" id="config-constraints" name="constraints" rows="3" placeholder="填写边界条件、技术前提或不可妥协的要求" aria-label="补充约束" aria-invalid="${String(!!r)}" ${o?`disabled`:``}>${K(e.draft.constraints)}</textarea>
        <span class="field-error-slot" data-error-for="constraints">${r}</span>
      </div>
    </details>

    ${Ct({fieldName:`maxDiscussionRounds`,rawInputValue:e.maxRoundsInput,effectiveValue:e.maxRoundsError?null:e.draft.maxDiscussionRounds??3,errorHtml:i,disabled:o,open:!!i})}

    <div class="field-group">
      <div class="field-label-row">
        <span class="field-label">会议席位（${e.draft.seats.length}）</span>
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="toggle-agent-picker" aria-expanded="${String(e.agentPickerOpen)}" ${o||e.draft.seats.length>=12?`disabled`:``}>
          ${Y(`plus`)}<span>${e.agentPickerOpen?`收起选择`:`添加席位`}</span>
        </button>
      </div>
      ${u}
      ${ir(e)}
      <span class="field-error-slot" data-error-for="seats">${a}</span>
      ${d}
    </div>

    <div class="setup-submit-row">
      <span class="setup-submit-hint">保存后在原终端发起</span>
      <div class="setup-submit-actions">
        <button type="button" class="orca-btn orca-btn-ghost" data-action="discard-edits" ${!e.dirty||o?`disabled`:``}>${Y(`undo`)}<span>还原</span></button>
        <button type="submit" class="orca-btn orca-btn-solid" id="save-config-btn" ${o?`disabled`:``}>${Y(`check`)}<span>${o?`保存中…`:`保存配置`}</span></button>
      </div>
    </div>
  </form>`}function sr(e,t){let n=t?.nowMs;if(e.hostStatus===`no_host`)return{phasePillText:`未连接`,phasePillClass:`status-pill is-warn`,historyActive:!1,historyDisabled:!0,refreshDisabled:!0,diagnosticsOpen:e.diagnosticsOpen,bodyHtml:Zn(e)+Qn(),composerHtml:``,footerDotClass:`status-dot status-warn`,footerHostText:`未检测到 Orca 宿主`,footerMetaText:``};if(e.hostStatus===`loading`)return{phasePillText:`读取中`,phasePillClass:`status-pill is-working`,historyActive:!1,historyDisabled:!0,refreshDisabled:!0,diagnosticsOpen:e.diagnosticsOpen,bodyHtml:Zn(e)+$n(),composerHtml:``,footerDotClass:`status-dot status-working`,footerHostText:`正在读取…`,footerMetaText:``};if(e.hostStatus===`integration`){let t=Dn(e.integration);return{phasePillText:t.pillText,phasePillClass:t.pillClass,historyActive:!1,historyDisabled:!0,refreshDisabled:e.integration.busy!==`idle`,diagnosticsOpen:e.diagnosticsOpen,bodyHtml:Zn(e,n)+Nn({integration:e.integration,readError:e.readError,hasLocalDraft:e.dirty,nowMs:n}),composerHtml:``,footerDotClass:t.footerDotClass,footerHostText:t.footerHostText,footerMetaText:t.footerMetaText}}if(e.hostStatus===`error`||!e.panel||!e.configProject||e.configRevision===null){let t=e.readError??{code:`invalid_response`,message:`未能获取当前项目状态。`};return{phasePillText:`读取失败`,phasePillClass:`status-pill is-error`,historyActive:!1,historyDisabled:!0,refreshDisabled:e.integration.busy!==`idle`,diagnosticsOpen:e.diagnosticsOpen,bodyHtml:Zn(e)+er(t,e.dirty,e),composerHtml:``,footerDotClass:`status-dot status-error`,footerHostText:`读取失败`,footerMetaText:``}}let r,i,a,o,s,c=e.viewMode===`history`,l=e.panel.state===`meeting`;if(c){if(e.selectedHistoryDetail){let t=hn(e.selectedHistoryDetail);r=t.pillText,i=t.pillClass,s=t.footerMeta}else r=`历史记录`,i=`status-pill`,s=`历史会议（只读）`;a=l?`status-dot status-working`:e.selectedHistoryDetail?.conclusion?.outcome===`consensus`?`status-dot status-ok`:e.selectedHistoryDetail?.conclusion?.outcome===`disagreement`?`status-dot status-warn`:`status-dot status-info`,o=l?`当前另有活动会议进行中`:`历史会议只读回看`}else if(e.panel.state===`unbound`)e.panel.reason===`host_binding_expired`?(r=`主持已过期`,i=`status-pill is-warn`,a=`status-dot status-warn`,o=`原主持会话已过期`,s=``):e.panel.reason===`host_binding_unverified`?(r=`待核验`,i=`status-pill is-warn`,a=`status-dot status-warn`,o=`原主持状态待核验`,s=``):(r=`未发起`,i=`status-pill`,a=`status-dot status-info`,o=`当前终端主持`,s=`在原主持对话确认后发起`);else if(e.panel.state===`empty`)r=`无会议`,i=`status-pill`,a=`status-dot status-ok`,o=`原终端主持已就绪`,s=`在原主持对话确认后发起`;else{let t=Xe(e.panel.phase,e.panel.discussion?.roundNumber,e.panel.configuration.maxDiscussionRounds);r=t.pillText,i=e.panel.binding===`bound`?t.pillClass:`status-pill is-warn`,a=e.panel.binding===`bound`?e.panel.phase===`consensus`||e.panel.phase===`proposals_complete`?`status-dot status-ok`:e.panel.phase===`needs_attention`||e.panel.phase===`disagreement`?`status-dot status-warn`:e.panel.phase===`proposals_running`||e.panel.phase===`discussion_running`?`status-dot status-working`:`status-dot status-info`:`status-dot status-warn`,o=e.panel.binding===`bound`?`当前终端主持`:e.panel.binding===`expired`?`原主持会话已过期`:`原主持状态待核验`,s=t.footerMeta}let u=Zn(e,n),d=tr(e),f=nr(e.remoteConfigNotice),p;if(c){let t=gn({hasActiveMeeting:l,hasUnsavedDraft:e.dirty,historyCount:e.historyItems.length,hasMoreHistory:e.historyNextCursor!==null,drawerOpen:e.historyDrawerOpen,closedAt:e.selectedHistoryDetail?.closedAt??null}),n=l?_n():``,r=e.historyDrawerOpen||e.historyItems.length===0?vn({status:e.historyListStatus,items:e.historyItems,nextCursor:e.historyNextCursor,loadingMore:e.historyLoadingMore,error:e.historyListError,selectedMeetingId:e.selectedHistoryMeetingId,hasActiveMeeting:l}):``,i=``;e.selectedHistoryMeetingId&&(e.selectedHistoryStatus===`loading`&&!e.selectedHistoryDetail?i=xn():e.selectedHistoryStatus===`error`&&!e.selectedHistoryDetail?i=bn(e.selectedHistoryError??{code:`meeting_not_found`,message:`无法读取历史会议详情。`}):e.selectedHistoryDetail&&(i=un({panel:e.selectedHistoryDetail,isReadOnlyHistory:!0,availableAgents:e.availableAgents,statementsStatus:e.historyStatementsStatus,statements:e.historyStatements,statementsNextCursor:e.historyStatementsNextCursor,statementsLoadingMore:e.historyStatementsLoadingMore,statementsError:e.historyStatementsError,expandedStatements:e.historyExpandedStatements,statementTexts:e.historyStatementTexts,meetingHistory:e.selectedHistoryDetail,activeTab:e.historyMeetingTab,highlightedStatementId:e.historyHighlightedStatementId,followupsStatus:e.historyFollowupsStatus,followups:e.historyFollowups,followupsNextCursor:e.historyFollowupsNextCursor,followupsLoadingMore:e.historyFollowupsLoadingMore,followupsError:e.historyFollowupsError,followupDetails:e.historyFollowupDetails,locatedStatement:e.historyLocatedStatement}))),p=t+n+r+i}else if(e.panel.state===`meeting`){let t=e.dirty||e.saveStatus===`error`||e.saveStatus===`saved`;p=un({panel:e.panel,availableAgents:e.availableAgents,statementsStatus:e.statementsStatus,statements:e.statements,statementsNextCursor:e.statementsNextCursor,statementsLoadingMore:e.statementsLoadingMore,statementsError:e.statementsError,expandedStatements:e.expandedStatements,statementTexts:e.statementTexts,meetingHistory:e.meetingHistory,activeTab:e.meetingTab,highlightedStatementId:e.highlightedStatementId,followupsStatus:e.followupsStatus,followups:e.followups,followupsNextCursor:e.followupsNextCursor,followupsLoadingMore:e.followupsLoadingMore,followupsError:e.followupsError,followupDetails:e.followupDetails,meetingFollowupCapability:e.meetingFollowupCapability,activeComposerSourceId:e.followupDraft?.scope.referenceStatementId??null,composerOpen:!!e.followupDraft?.open,locatedStatement:e.locatedStatement})+`<details class="meeting-config-details" data-fold-id="meeting-config" ${t?`open`:``}>
        <summary><span class="disclosure-summary-left">${Y(`chevron`,`disclosure-chevron`)}<span>准备配置</span></span></summary>
        ${or(e)}
      </details>`}else p=(e.historyItems.length>0?yn(e.historyItems[0]):``)+rr(e)+or(e);let m=``;if(!c&&e.panel.state===`meeting`&&e.followupDraft){let t=e.panel,n=new Map(t.configuration.seats.map(e=>[e.seatId,e])),r=new Set(e.followups.filter(Et).map(e=>e.targetSeatId)),i=t=>{if(!t)return null;let r=e.statementTexts[t],i=e.statements.find(e=>e.statementId===t),a=i??r?.statement;if(!a)return null;let o=n.get(a.seatId),s=o?Wn(e.availableAgents,o.agent)?.name??o.agent:``;return{statementId:t,authorName:o?.displayName||s||`原发言`,preview:r?.text||i?.preview||``}},a=t.configuration.seats.map(n=>{let i=Wn(e.availableAgents,n.agent)?.name??n.agent,a=t.seatProgress.find(e=>e.seatId===n.seatId)?.status,o=r.has(n.seatId)||a===`dispatched`||a===`reserved`;return{seatId:n.seatId,displayName:n.displayName||i,agentId:n.agent,agentLabel:i,role:n.role,busy:o}}),o=e.followupTargetCapability&&!e.followupTargetCapability.enabled?I(e.followupTargetCapability.reason):null;m=Vt({draft:e.followupDraft,seats:a,referenceQuote:i(e.followupDraft.scope.referenceStatementId),pendingSwitchQuote:i(e.followupDraft.pendingSwitchStatementId),capabilityDisabledReason:o})}return{phasePillText:r,phasePillClass:i,historyActive:c,historyDisabled:!1,refreshDisabled:e.isRefreshing||e.saveStatus===`saving`,diagnosticsOpen:e.diagnosticsOpen,bodyHtml:u+d+f+p,composerHtml:m,footerDotClass:a,footerHostText:o,footerMetaText:e.isRefreshing?`刷新中…`:s}}function cr(e){return typeof CSS<`u`&&typeof CSS.escape==`function`?CSS.escape(e):e.replace(/["\\]/g,`\\$&`)}function lr(e){return e.replace(/\.(\d+)\./g,`[$1].`).replace(/\.(\d+)$/g,`[$1]`)}function ur(e,t){if(!e||e.length===0)return!1;let n=`seats[${t}].`;for(let t of e){let e=lr(t.field);if(e===`${n}displayName`||e===`${n}agent`||e===`${n}role`)return!0}return!1}function dr(e,t,n,r){let i=JSON.stringify([n.configProject?.hostId,n.configProject?.projectId,n.configProject?.workspaceId,n.viewMode,n.panel?.state===`meeting`?n.panel.meetingId:null,...e.id===`composer-slot`?[n.followupDraft?.scope,n.followupDraft?.requestId]:[]]),a=new Map([[t,e]]);if(r===i)for(let n of t.querySelectorAll(`#config-form, #followup-form`)){let r=e.querySelector(`#${n.id}`);if(!r)continue;let i=e=>JSON.stringify([e.tagName,e.closest(`[data-seat-id]`)?.getAttribute(`data-seat-id`),e.getAttribute(`data-seat-field`)??(e.id||e.getAttribute(`name`))]),o=new Map(Array.from(r.querySelectorAll(`input, textarea, select`),e=>[i(e),e])),s=(n,r)=>{let i=n,o=r;for(;i&&o&&i!==e&&o!==t&&i.tagName===o.tagName;)a.set(o,i),i=i.parentElement,o=o.parentElement};s(r,n);for(let e of n.querySelectorAll(`input, textarea, select`)){let t=o.get(i(e));t&&s(t,e)}}let o=(t,n)=>{if(t!==e){for(let e of Array.from(t.attributes))e.name===`open`&&t.tagName===`DETAILS`||n.hasAttribute(e.name)||t.removeAttribute(e.name);for(let e of n.attributes)t.getAttribute(e.name)!==e.value&&t.setAttribute(e.name,e.value)}let r=t.matches(`input, textarea, select`),i=r?n.value:void 0;if(!t.matches(`input, textarea`)){let e=Array.from(n.childNodes),r=new Set(e.map(e=>a.get(e)));for(let e of Array.from(t.childNodes))r.has(e)||t.removeChild(e);let i=t.firstChild;for(let n of e){let e=a.get(n);e?(e!==i&&t.insertBefore(e,i),o(e,n),i=e.nextSibling):t.insertBefore(n,i)}}if(r){let e=t;e.value!==i&&(e.value=i)}};return o(e,t),i}function fr(e,t,n){let r=t.viewMode===`history`?t.historyHighlightedStatementId:t.highlightedStatementId,i=r?`stmt-${r}`:null;for(let t of e.querySelectorAll(`#panel-body .is-highlighted`))t.id!==i&&t.classList.remove(`is-highlighted`);let a=e.getElementById(`dirty-indicator`);a&&(a.textContent=t.dirty?`未保存更改`:t.savedConfiguration===null?`尚未保存`:`已保存`,a.classList.toggle(`is-dirty`,t.dirty));let o=e.querySelector(`[data-action="discard-edits"]`);o&&`disabled`in o&&(o.disabled=!t.dirty||t.saveStatus===`saving`);let s=t.followupDraft;if(s){let n=s.submitting||!!s.submitError?.retrySameRequest,r=e.getElementById(`followup-question-input`);r&&(r.disabled=n||!(!t.followupTargetCapability||t.followupTargetCapability.enabled));for(let t of e.querySelectorAll(`[data-action="select-followup-target"]`))t.disabled=n}if(n){let r=cr(n),i=e.querySelector(`[data-error-for="${r}"]`);i&&(i.innerHTML=``);let a=e.querySelector(`[name="${r}"]`);if(a&&(a.classList.remove(`is-invalid`),a.setAttribute(`aria-invalid`,`false`)),n===`followupQuestion`){let n=e.getElementById(`followup-submit-btn`);if(n&&`disabled`in n){let e=t.followupDraft,r=!e?.submitError?.retrySameRequest&&t.followupTargetCapability&&!t.followupTargetCapability.enabled;n.disabled=!e||e.submitting||!!r||e.targetSeatId.length===0||e.question.trim().length===0}return}if(n===`maxDiscussionRounds`){let n=e.getElementById(`discussion-rounds-summary`),r=e.getElementById(`config-max-rounds`),a=t.maxRoundsError?null:t.draft.maxDiscussionRounds??3;n&&(n.textContent=a===null?`需修正`:`最多 ${a} 轮`,n.classList.toggle(`is-invalid`,!!t.maxRoundsError)),i&&(i.textContent=t.maxRoundsError??``,i.classList.toggle(`has-error`,!!t.maxRoundsError)),r&&(`value`in r&&r.value!==t.maxRoundsInput&&(r.value=t.maxRoundsInput),r.classList.toggle(`is-invalid`,!!t.maxRoundsError),r.setAttribute(`aria-invalid`,String(!!t.maxRoundsError)));for(let t of e.querySelectorAll(`[data-action="set-max-rounds"]`)){let e=t.getAttribute?.(`data-rounds`),n=a!==null&&e===String(a);t.classList.toggle(`is-active`,n),t.setAttribute(`aria-pressed`,String(n))}let o=t.saveStatus===`saving`,s=e.querySelector(`[data-action="step-max-rounds"][data-delta="-1"]`);s&&`disabled`in s&&(s.disabled=o||a!==null&&a<=1);let c=e.querySelector(`[data-action="step-max-rounds"][data-delta="1"]`);c&&`disabled`in c&&(c.disabled=o||a!==null&&a>=10)}let o=/^seats\[(\d+)\]\.(displayName|agent|role)$/.exec(n);if(o&&o[1]){let n=Number(o[1]),r=o[2],i=t.draft.seats[n];if(i){if(r===`displayName`){let r=e.querySelector(`[data-seat-index="${n}"] .seat-row-name`);if(r){let e=t.availableAgents.find(e=>e.id===i.agent)?.name??i.agent;r.textContent=i.displayName||e}}else if(r===`role`){let t=Be(i.role),r=e.querySelector(`[data-seat-index="${n}"] .seat-role-badge`);r&&(r.textContent=t.badgeLabel,r.classList.toggle(`is-custom`,t.presetId===`custom`));let a=e.querySelector(`[data-seat-index="${n}"] .seat-role-snippet`);a&&(a.textContent=t.previewText)}let a=e.querySelector(`.seat-item[data-seat-index="${n}"]`);a&&a.classList.toggle(`has-error`,ur(t.saveError?.fields,n))}}}t.saveError||e.getElementById(`save-error-banner`)?.remove()}function pr(e){let t=e.highlightDurationMs??1800,n=0,r=!1,i;function a(){i!==void 0&&(e.scheduler.clearTimeout(i),i=void 0)}return{async locate(o){if(r||!o)return;let s=++n;if(a(),await e.locateStatement(o),r||s!==n||e.getActiveHighlightId()!==o)return;let c=e.findTargetElement(o);c&&(c.scrollIntoView({block:`nearest`}),c.focus({preventScroll:!0})),a(),i=e.scheduler.setTimeout(()=>{i=void 0,r||s!==n||e.getActiveHighlightId()===o&&e.clearHighlight()},t)},dispose(){r=!0,n+=1,a()}}}function Z(e,t){let n=document.querySelector(e);if(!(n instanceof t))throw Error(`Expected element matching "${e}"`);return n}function mr(e){document.documentElement.classList.toggle(`dark`,e===`dark`),document.documentElement.classList.toggle(`light`,e===`light`)}function hr(e){let t=document.documentElement;t.classList.contains(`dark`)||t.classList.contains(`light`)||mr(e?typeof window.matchMedia!=`function`||window.matchMedia(`(prefers-color-scheme: dark)`).matches?`dark`:`light`:`dark`)}var Q;function gr(e){let t=Z(`#toast`,HTMLElement);t.textContent=e,t.classList.add(`visible`),Q!==void 0&&window.clearTimeout(Q),Q=window.setTimeout(()=>t.classList.remove(`visible`),3200)}function _r(e){return e===`displayName`||e===`agent`||e===`role`}function vr(e){return e===`general`||e===`architect`||e===`engineer`||e===`reviewer`||e===`ops`||e===`custom`}function $(e){let t=document.querySelector(e);t instanceof HTMLElement&&t.focus()}function yr(){let e=Pe(window);hr(e!==null);let t=[];e?.on&&t.push(e.on(`theme`,e=>{e&&(e.colorScheme===`dark`||e.colorScheme===`light`)&&mr(e.colorScheme)})),window.addEventListener(`pagehide`,()=>{Q!==void 0&&(window.clearTimeout(Q),Q=void 0);for(let e of t)e.dispose();t.length=0});let n=Z(`#panel-phase-pill`,HTMLElement),r=Z(`[data-action="toggle-history"]`,HTMLButtonElement),i=Z(`[data-action="reload"]`,HTMLButtonElement),a=Z(`[data-action="toggle-diagnostics"]`,HTMLButtonElement),o=Z(`#panel-body`,HTMLElement),s=Z(`#composer-slot`,HTMLElement),c=Z(`#footer-status-dot`,HTMLElement),l=Z(`#footer-host-text`,HTMLElement),u=Z(`#footer-meta-text`,HTMLElement),d,f;function p(e){let t=o.scrollTop,p=new Set;for(let e of o.querySelectorAll(`details[data-fold-id][open]`)){let t=e.getAttribute(`data-fold-id`);t&&p.add(t)}let m=sr(e);n.textContent=m.phasePillText,n.className=m.phasePillClass,r.disabled=m.historyDisabled,r.setAttribute(`aria-expanded`,String(m.historyActive)),r.classList.toggle(`is-active`,m.historyActive),i.disabled=m.refreshDisabled,a.setAttribute(`aria-expanded`,String(m.diagnosticsOpen)),a.classList.toggle(`is-active`,m.diagnosticsOpen);let h=document.createElement(`div`);h.innerHTML=m.bodyHtml;let g=document.createElement(`div`);g.innerHTML=m.composerHtml,d=dr(o,h,e,d),f=dr(s,g,e,f);for(let e of p){let t=o.querySelector(`details[data-fold-id="${CSS.escape(e)}"]`);t instanceof HTMLDetailsElement&&!t.open&&(t.open=!0)}c.className=m.footerDotClass,l.textContent=m.footerHostText,u.textContent=m.footerMetaText,o.scrollTop=t}function m(e,t){fr(document,e,t)}let h,g=Yn(e,(e,t)=>{t?p(e):m(e,h),h=void 0});e&&t.push(g.subscribeEvents());let _=pr({locateStatement:e=>g.locateStatement(e),getActiveHighlightId:()=>{let e=g.getState();return e.viewMode===`history`?e.historyHighlightedStatementId:e.highlightedStatementId},clearHighlight:()=>g.clearHighlight(),findTargetElement:e=>{let t=document.getElementById(`stmt-${e}`)??o.querySelector(`.located-statement-box`);return t instanceof HTMLElement?t:null},scheduler:{setTimeout:(e,t)=>window.setTimeout(e,t),clearTimeout:e=>window.clearTimeout(e)}});t.push(_),document.addEventListener(`click`,e=>{if(!(e.target instanceof Element))return;let t=e.target.closest(`button`);if(t instanceof HTMLButtonElement&&!t.disabled)switch(t.dataset.action){case`toggle-history`:g.toggleHistory();break;case`toggle-history-drawer`:g.toggleHistoryDrawer();break;case`open-recent-history`:g.openRecentHistory();break;case`return-to-current`:case`return-to-setup`:g.returnToCurrent();break;case`reload-history`:g.reloadHistoryList();break;case`load-more-history`:g.loadMoreHistory();break;case`select-history-meeting`:{let e=Number(t.dataset.historyIndex),n=Number.isInteger(e)?g.getState().historyItems[e]:void 0;n&&g.selectHistoryMeeting(n.meetingId);break}case`reload-selected-history`:g.reloadSelectedHistory();break;case`reload`:g.reload();break;case`reload-catalog`:g.reloadCatalog();break;case`reload-statements`:g.reloadStatements();break;case`load-more-statements`:g.loadMoreStatements();break;case`switch-meeting-tab`:{let e=t.dataset.meetingTab;(e===`discussion`||e===`conclusion`)&&(g.setMeetingTab(e),$(`#tab-${e}`));break}case`locate-statement`:{let e=t.dataset.statementId;e&&_.locate(e);break}case`dismiss-located-statement`:g.dismissLocatedStatement();break;case`ask-followup`:{let e=t.dataset.statementId;e&&g.openFollowupComposer(e).then(()=>{$(`#followup-question-input`)});break}case`collapse-followup`:{let e=g.getState().followupDraft?.scope.referenceStatementId;g.collapseFollowupComposer(),document.getElementById(`followup-draft-restore`)?$(`#followup-draft-restore [data-action="resume-followup-draft"]`):e&&$(`[data-action="ask-followup"][data-statement-id="${CSS.escape(e)}"]`);break}case`cancel-followup`:{let e=g.getState().followupDraft?.scope.referenceStatementId;g.cancelFollowupComposer(),e&&$(`[data-action="ask-followup"][data-statement-id="${CSS.escape(e)}"]`);break}case`resume-followup-draft`:g.resumeFollowupDraft().then(()=>{$(`#followup-question-input`)});break;case`discard-followup-draft`:{let e=g.getState().followupDraft?.scope.referenceStatementId;g.cancelFollowupComposer(),e&&$(`[data-action="ask-followup"][data-statement-id="${CSS.escape(e)}"]`);break}case`confirm-switch-followup`:g.confirmSwitchFollowup().then(()=>{$(`#followup-question-input`)});break;case`cancel-switch-followup`:g.cancelSwitchFollowup(),$(`#followup-question-input`);break;case`reload-followups`:g.reloadFollowups();break;case`load-more-followups`:g.loadMoreFollowups();break;case`toggle-statement`:{let e=t.dataset.statementId;if(e){let t=document.getElementById(`stmt-${e}`),n=t?t.getBoundingClientRect().top:null;g.toggleStatementExpanded(e).then(()=>{let t=document.getElementById(`stmt-${e}`);if(n!==null&&t){let e=t.getBoundingClientRect().top-n;Math.abs(e)>1&&(o.scrollTop+=e)}let r=document.querySelector(`[data-action="toggle-statement"][data-statement-id="${CSS.escape(e)}"]`);r instanceof HTMLElement&&r.focus({preventScroll:!0})})}break}case`load-statement-more`:{let e=t.dataset.statementId;if(e){let t=document.getElementById(`stmt-${e}`),n=t?t.getBoundingClientRect().top:null;g.loadStatementMoreText(e).then(()=>{let t=document.getElementById(`stmt-${e}`);if(n!==null&&t){let e=t.getBoundingClientRect().top-n;Math.abs(e)>1&&(o.scrollTop+=e)}})}break}case`toggle-diagnostics`:g.toggleDiagnostics();break;case`integration-plan-install`:g.planInstallIntegration().then(e=>{$(e?`#integration-confirm-install-btn, #integration-install-plan button`:`#integration-error-banner button`)});break;case`integration-apply-install`:g.applyInstallIntegration().then(e=>{e?gr(`Refra 应用级接入已启用`):$(`#integration-error-banner button`)});break;case`integration-plan-remove`:g.planRemoveIntegration().then(e=>{$(e?`#integration-confirm-remove-btn, #integration-remove-plan button`:`#integration-remove-error button`)});break;case`integration-apply-remove`:g.applyRemoveIntegration().then(e=>{e?(gr(`已移除并停用应用级接入`),$(`#integration-removal-receipt button, #integration-enable-btn`)):$(`#integration-remove-error button`)});break;case`integration-cancel-plan`:{let e=g.getState().integration.pendingPlan?.operation===`remove`;g.cancelIntegrationPlan(),$(e?`#integration-plan-remove-btn`:`#integration-enable-btn`);break}case`integration-dismiss-removal`:g.dismissIntegrationRemoval(),$(`#integration-enable-btn`);break;case`toggle-agent-picker`:g.toggleAgentPicker(),g.getState().agentPickerOpen&&$(`#agent-picker .agent-option-btn, #agent-picker [data-action="reload-catalog"]`);break;case`close-agent-picker`:g.toggleAgentPicker(!1),$(`[data-action="toggle-agent-picker"]`);break;case`select-followup-target`:{let e=t.dataset.seatId;e&&g.setFollowupTargetSeat(e);break}case`set-max-rounds`:{let e=t.dataset.rounds;e&&(h=`maxDiscussionRounds`,g.setMaxDiscussionRounds(e));break}case`step-max-rounds`:{let e=Number(t.dataset.delta);if(Number.isInteger(e)&&e!==0){let t=g.getState().draft.maxDiscussionRounds??3,n=Math.max(1,Math.min(10,t+e));h=`maxDiscussionRounds`,g.setMaxDiscussionRounds(String(n))}break}case`pick-agent`:{let e=t.dataset.agentId;if(e){let t=g.addSeatFromAgent(e);t&&(gr(`已添加席位：${t.displayName}`),g.getState().agentPickerOpen?$(`#agent-picker [data-agent-id="${CSS.escape(e)}"]`):$(`[data-seat-id="${CSS.escape(t.seatId)}"] [data-action="toggle-seat-editor"]`))}break}case`toggle-seat-editor`:{let e=t.dataset.seatId;if(e){let t=g.getState().expandedSeatId===e;g.toggleSeatEditor(e),$(t?`[data-seat-id="${CSS.escape(e)}"] [data-action="toggle-seat-editor"]`:`[data-seat-editor="${CSS.escape(e)}"] [data-seat-field="displayName"]`)}break}case`select-role-preset`:{let e=Number(t.dataset.seatIndex),n=t.dataset.presetId;Number.isInteger(e)&&vr(n)&&(g.selectSeatRolePreset(e,n),n===`custom`&&$(`[data-seat-index="${e}"][data-seat-field="role"]`));break}case`remove-seat`:{let e=Number(t.dataset.seatIndex);Number.isInteger(e)&&(g.removeSeat(e),gr(`已从草稿移除席位，可点击“还原”恢复。`));break}case`discard-edits`:g.discardLocalEdits(),gr(`已还原为上次保存的配置。`)}}),document.addEventListener(`keydown`,e=>{if(e.key===`Escape`){let t=g.getState().integration.pendingPlan,n=g.getState().integration.busy;if(t&&n!==`applying`&&n!==`removing`){e.preventDefault();let n=t.operation===`remove`;g.cancelIntegrationPlan(),$(n?`#integration-plan-remove-btn`:`#integration-enable-btn`);return}if(g.getState().agentPickerOpen){e.preventDefault(),g.toggleAgentPicker(!1),$(`[data-action="toggle-agent-picker"]`);return}let r=g.getState().followupDraft;if(r?.open&&!r.submitting){e.preventDefault();let t=r.scope.referenceStatementId;g.collapseFollowupComposer(),document.getElementById(`followup-draft-restore`)?$(`#followup-draft-restore [data-action="resume-followup-draft"]`):$(`[data-action="ask-followup"][data-statement-id="${CSS.escape(t)}"]`);return}}e.key===`Enter`&&(e.metaKey||e.ctrlKey)&&e.target instanceof HTMLTextAreaElement&&e.target.id===`followup-question-input`&&(e.preventDefault(),g.submitFollowup())}),document.addEventListener(`input`,e=>{let t=e.target;if(t instanceof HTMLTextAreaElement&&t.id===`config-topic`)h=`topic`,g.setTopic(t.value);else if(t instanceof HTMLTextAreaElement&&t.id===`config-constraints`)h=`constraints`,g.setConstraints(t.value);else if(t instanceof HTMLTextAreaElement&&t.id===`followup-question-input`)h=`followupQuestion`,g.setFollowupQuestion(t.value);else if(t instanceof HTMLInputElement&&t.id===`config-max-rounds`)h=`maxDiscussionRounds`,g.setMaxDiscussionRounds(t.value);else if((t instanceof HTMLInputElement||t instanceof HTMLTextAreaElement)&&t.dataset.seatIndex!==void 0&&_r(t.dataset.seatField)){let e=Number(t.dataset.seatIndex);Number.isInteger(e)&&(h=`seats[${e}].${t.dataset.seatField}`,g.setSeatField(e,t.dataset.seatField,t.value))}}),document.addEventListener(`change`,e=>{let t=e.target;if(t instanceof HTMLSelectElement&&t.dataset.seatIndex!==void 0&&t.dataset.seatField===`agent`){let e=Number(t.dataset.seatIndex);Number.isInteger(e)&&g.setSeatField(e,`agent`,t.value)}}),document.addEventListener(`submit`,e=>{let t=e.target;t instanceof HTMLFormElement&&(t.id===`followup-form`?(e.preventDefault(),g.submitFollowup()):t.id===`config-form`&&(e.preventDefault(),g.save().then(e=>{e?gr(`已保存`):document.getElementById(`save-error-banner`)?.scrollIntoView({block:`nearest`})})))}),p(g.getState()),e&&g.load()}yr();