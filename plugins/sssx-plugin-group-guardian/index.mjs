import fs from 'node:fs';
import path from 'node:path';

// ===================== 可自行调整的参数 =====================
const SETTINGS = {
  pointsPerCheckin: 10,       // 每日签到积分
  adminCost: 1000,            // 兑换管理员所需积分
  challengeMin: 2,            // 算术题最小数字
  challengeMax: 20,           // 算术题最大数字
  // 入群申请密码：申请人需在申请理由/验证消息中填写其中任意一个。
  joinPassword: {
    enabled: true,
    // 在这里自定义入群密码；可填写一个或多个。开启审核时留空数组会拒绝所有申请。
    accepted: ['普罗才不会兽化人类'],
    rejectReason: '入群密码错误或未填写，请填写正确密码后重新申请。',
  },
};

const PLUGIN_TAG = '[群卫士]';
let storeFile = '';
let store = { users: {}, pending: {} };
const officialReplySeq = new Map();

function protocolOf(ctx, event) {
  const p = ctx?.frameworkEnv?.protocol;
  if (p === 'qq_official') return 'qq_official';
  if (p === 'onebot') return 'onebot';
  return event?.qq_official ? 'qq_official' : 'onebot';
}

function dataFile(ctx) {
  return path.join(ctx.dataPath, 'group-guardian.json');
}

function loadStore(ctx) {
  storeFile = dataFile(ctx);
  fs.mkdirSync(ctx.dataPath, { recursive: true });
  try {
    const parsed = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
    store = {
      users: parsed && parsed.users && typeof parsed.users === 'object' ? parsed.users : {},
      pending: parsed && parsed.pending && typeof parsed.pending === 'object' ? parsed.pending : {},
    };
  } catch {
    store = { users: {}, pending: {} };
  }
}

function saveStore() {
  if (!storeFile) return;
  const tmp = `${storeFile}.tmp`;
  fs.mkdirSync(path.dirname(storeFile), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmp, storeFile);
}

function groupIdOf(event) {
  return String(event?.group_openid ?? event?.group_id ?? '').trim();
}

function userIdOf(ctx, event) {
  if (protocolOf(ctx, event) === 'qq_official') {
    return String(event?.author?.member_openid ?? event?.member_openid ?? '').trim();
  }
  return String(event?.user_id ?? '').trim();
}

function userRoleOf(ctx, event) {
  if (protocolOf(ctx, event) === 'qq_official') {
    return String(event?.author?.member_role ?? 'member').toLowerCase();
  }
  return String(event?.sender?.role ?? 'member').toLowerCase();
}

function storeKey(groupId, userId) {
  return `${String(groupId)}::${String(userId)}`;
}

function getUserRecord(groupId, userId) {
  const key = storeKey(groupId, userId);
  if (!store.users[key] || typeof store.users[key] !== 'object') {
    store.users[key] = {
      groupId: String(groupId),
      userId: String(userId),
      points: 0,
      lastCheckin: '',
      adminRedeemRequested: false,
      adminExchanges: 0,
    };
  }
  const rec = store.users[key];
  if (!Number.isFinite(Number(rec.points))) rec.points = 0;
  if (typeof rec.lastCheckin !== 'string') rec.lastCheckin = '';
  if (typeof rec.adminRedeemRequested !== 'boolean') rec.adminRedeemRequested = false;
  if (!Number.isFinite(Number(rec.adminExchanges))) rec.adminExchanges = 0;
  return rec;
}

function todayLocal() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function createChallenge() {
  const ops = ['+', '-', '×'];
  const op = ops[randomInt(0, ops.length - 1)];
  let a = randomInt(SETTINGS.challengeMin, SETTINGS.challengeMax);
  let b = randomInt(SETTINGS.challengeMin, SETTINGS.challengeMax);
  let answer;
  if (op === '+') answer = a + b;
  if (op === '-') {
    if (a < b) [a, b] = [b, a];
    answer = a - b;
  }
  if (op === '×') answer = a * b;
  return { question: `${a} ${op} ${b} = ?`, answer: String(answer) };
}

function getMessageText(ctx, event) {
  if (protocolOf(ctx, event) === 'qq_official') {
    return String(event?.content ?? '')
      .replace(/<@[^>]*>/g, '')
      .replace(/<qqbot-at-user[^>]*>/gi, '')
      .replace(/^(?:@\S+\s*)+/, '')
      .trim();
  }

  const parts = Array.isArray(event?.message) ? event.message : [];
  const fromSegments = parts
    .filter((part) => part && part.type === 'text')
    .map((part) => String(part?.data?.text ?? ''))
    .join('')
    .trim();
  if (fromSegments) return fromSegments;
  return typeof event?.raw_message === 'string' ? event.raw_message.trim() : '';
}

function isGroupMessage(ctx, event) {
  if (protocolOf(ctx, event) === 'qq_official') {
    return event?.t === 'GROUP_AT_MESSAGE_CREATE' || event?.t === 'GROUP_MESSAGE_CREATE';
  }
  return event?.post_type === 'message' && event?.message_type === 'group';
}

function nextOfficialSeq(messageId) {
  const key = String(messageId ?? '');
  const next = (officialReplySeq.get(key) ?? 0) + 1;
  officialReplySeq.set(key, next);
  if (officialReplySeq.size > 500) {
    for (const k of officialReplySeq.keys()) {
      officialReplySeq.delete(k);
      if (officialReplySeq.size <= 200) break;
    }
  }
  return next;
}

async function sendGroupText(ctx, groupId, text) {
  if (protocolOf(ctx) === 'qq_official') {
    // 进群事件 GROUP_MEMBER_ADD 不支持 event_id 被动回复；这里按主动群消息发送。
    // 若开放平台/群设置未开放主动群消息权限，接口会失败，插件会撤销该成员的待验证状态。
    return ctx.actions.call(`/v2/groups/${encodeURIComponent(String(groupId))}/messages`, {
      content: String(text),
      msg_type: 0,
    });
  }
  return ctx.actions.call('send_group_msg', {
    group_id: Number(groupId),
    message: String(text),
  });
}

async function sendReply(ctx, event, text) {
  const groupId = groupIdOf(event);
  if (!groupId) return;
  if (protocolOf(ctx, event) === 'qq_official') {
    const messageId = event?.id;
    const body = { content: String(text), msg_type: 0 };
    if (messageId) {
      body.msg_id = messageId;
      body.msg_seq = nextOfficialSeq(messageId);
    }
    return ctx.actions.call(`/v2/groups/${encodeURIComponent(groupId)}/messages`, body);
  }
  return ctx.actions.call('send_group_msg', {
    group_id: Number(groupId),
    message: String(text),
  });
}

async function beginVerification(ctx, groupId, userId, displayName = '') {
  if (!groupId || !userId) return;
  const key = storeKey(groupId, userId);
  if (store.pending[key]) return;

  const challenge = createChallenge();
  store.pending[key] = {
    groupId: String(groupId),
    userId: String(userId),
    question: challenge.question,
    answer: challenge.answer,
    createdAt: Date.now(),
    kickFailed: false,
  };
  saveStore();

  const who = displayName ? ` ${displayName}` : '';
  const prompt = `欢迎${who}加入群聊！入群后还需完成真人验证，请在群内回复算术题答案：${challenge.question}\n请只回复算术题的正确数字；答错将自动移出群聊。`;
  try {
    await sendGroupText(ctx, groupId, prompt);
    ctx.logger?.info?.(`${PLUGIN_TAG} 已向群 ${groupId} 的新成员 ${userId} 发起验证`);
  } catch (err) {
    delete store.pending[key];
    saveStore();
    ctx.logger?.error?.(`${PLUGIN_TAG} 发送入群验证失败，已取消该成员的待验证状态：${err?.message ?? err}`);
  }
}

async function kickMember(ctx, groupId, userId) {
  if (protocolOf(ctx) === 'qq_official') {
    // QQ 官方机器人群成员移除接口；开发者端与群设置均须开通“移除群成员”权限。
    return ctx.actions.call(`/v2/groups/${encodeURIComponent(String(groupId))}/batch_remove_members`, {
      member_openids: [String(userId)],
    });
  }
  return ctx.actions.call('set_group_kick', {
    group_id: Number(groupId),
    user_id: Number(userId),
  });
}

function parseAnswer(text) {
  const match = String(text).match(/^\s*(?:答案\s*[:：]?\s*)?(-?\d+)\s*$/);
  return match ? match[1] : null;
}

function isVerificationAnswerCorrect(text, expectedAnswer) {
  // 入群密码只用于申请阶段；入群后的第二阶段只接受算术题数字答案。
  const numericAnswer = parseAnswer(text);
  return numericAnswer !== null && numericAnswer === String(expectedAnswer);
}

async function processPendingVerification(ctx, event, text, groupId, userId) {
  const key = storeKey(groupId, userId);
  const pending = store.pending[key];
  if (!pending) return false;

  const role = userRoleOf(ctx, event);
  if (role === 'owner' || role === 'admin') {
    delete store.pending[key];
    saveStore();
    await sendReply(ctx, event, '检测到你已是群主/管理员，已跳过入群算术验证。');
    return true;
  }

  // 关键修复：无论之前移出操作是否失败，都必须先检查本次答案。
  // 旧逻辑会在 kickFailed=true 时直接重试踢人，导致用户随后提交正确答案也被踢出。
  if (isVerificationAnswerCorrect(text, pending.answer)) {
    delete store.pending[key];
    const rec = getUserRecord(groupId, userId);
    rec.verifiedAt = Date.now();
    saveStore();
    await sendReply(ctx, event, '✅ 验证通过！欢迎加入群聊，已解除新成员验证限制。发送“签到”可领取每日积分。');
    return true;
  }

  if (pending.kickFailed) {
    try {
      await kickMember(ctx, groupId, userId);
      delete store.pending[key];
      saveStore();
      await sendReply(ctx, event, '此前验证未通过，现已成功将你移出群聊。');
    } catch (err) {
      ctx.logger?.error?.(`${PLUGIN_TAG} 重试移出成员失败：${err?.message ?? err}`);
      await sendReply(ctx, event, `验证未通过，但自动移出失败，请管理员检查机器人权限。错误：${err?.message ?? err}`);
    }
    return true;
  }

  pending.kickFailed = true;
  saveStore();
  try {
    await kickMember(ctx, groupId, userId);
    delete store.pending[key];
    saveStore();
    await sendReply(ctx, event, '答案错误，已按群规将你移出群聊。');
  } catch (err) {
    ctx.logger?.error?.(`${PLUGIN_TAG} 答错后移出成员失败：${err?.message ?? err}`);
    await sendReply(ctx, event, `答案错误，但自动移出失败。请管理员检查机器人是否有踢人权限。验证状态已锁定；之后提交正确答案仍可通过验证。错误：${err?.message ?? err}`);
  }
  return true;
}

async function settleOfficialManualRedeem(ctx, event, groupId, userId) {
  if (protocolOf(ctx, event) !== 'qq_official') return false;
  const rec = getUserRecord(groupId, userId);
  if (!rec.adminRedeemRequested) return false;
  const role = userRoleOf(ctx, event);
  if (role !== 'admin' && role !== 'owner') return false;
  if (Number(rec.points) < SETTINGS.adminCost) {
    rec.adminRedeemRequested = false;
    saveStore();
    await sendReply(ctx, event, '检测到你已成为管理员，但当前积分不足，未扣除积分。');
    return true;
  }
  rec.points -= SETTINGS.adminCost;
  rec.adminRedeemRequested = false;
  rec.adminExchanges = Number(rec.adminExchanges || 0) + 1;
  saveStore();
  await sendReply(ctx, event, `✅ 已确认管理员兑换成功，扣除 ${SETTINGS.adminCost} 积分，剩余 ${rec.points} 积分。`);
  return true;
}

async function handleCheckin(ctx, event, groupId, userId) {
  const rec = getUserRecord(groupId, userId);
  const day = todayLocal();
  if (rec.lastCheckin === day) {
    await sendReply(ctx, event, `今天已经签到过了，当前积分：${rec.points}。明天再来吧！`);
    return;
  }
  rec.points += SETTINGS.pointsPerCheckin;
  rec.lastCheckin = day;
  saveStore();
  await sendReply(ctx, event, `🎉 签到成功！+${SETTINGS.pointsPerCheckin} 积分，当前余额：${rec.points}。达到 ${SETTINGS.adminCost} 积分可兑换管理员。`);
}

async function handleRedeem(ctx, event, groupId, userId) {
  const rec = getUserRecord(groupId, userId);
  const role = userRoleOf(ctx, event);
  if (role === 'owner' || role === 'admin') {
    await sendReply(ctx, event, '你已经是群主/管理员，无需兑换。');
    return;
  }
  if (Number(rec.points) < SETTINGS.adminCost) {
    await sendReply(ctx, event, `积分不足：当前 ${rec.points}，还差 ${SETTINGS.adminCost - rec.points} 积分。每日签到可获得 ${SETTINGS.pointsPerCheckin} 积分。`);
    return;
  }

  if (protocolOf(ctx, event) === 'qq_official') {
    rec.adminRedeemRequested = true;
    saveStore();
    await sendReply(ctx, event, `已记录管理员兑换申请。QQ 官方机器人暂不提供自动设置群管理员的接口，请联系群主手动授予管理员；授予后你再发一条消息，插件会核实身份并扣除 ${SETTINGS.adminCost} 积分。当前积分暂不扣除。`);
    return;
  }

  try {
    await ctx.actions.call('set_group_admin', {
      group_id: Number(groupId),
      user_id: Number(userId),
      enable: true,
    });
    rec.points -= SETTINGS.adminCost;
    rec.adminExchanges = Number(rec.adminExchanges || 0) + 1;
    saveStore();
    await sendReply(ctx, event, `🎉 管理员兑换成功！已授予管理员并扣除 ${SETTINGS.adminCost} 积分，剩余 ${rec.points} 积分。`);
  } catch (err) {
    await sendReply(ctx, event, `兑换失败，未扣除积分。请确认机器人有设置群管理员的权限（通常需要群主权限）。错误：${err?.message ?? err}`);
    ctx.logger?.error?.(`${PLUGIN_TAG} 设置群管理员失败：${err?.message ?? err}`);
  }
}

async function handleGroupMessage(ctx, event) {
  if (!isGroupMessage(ctx, event)) return;
  const groupId = groupIdOf(event);
  const userId = userIdOf(ctx, event);
  if (!groupId || !userId) return;

  const text = getMessageText(ctx, event);
  if (!text) return;

  // 若 QQ 官方群里的兑换申请人已被群主手动授予管理员，在其下次发言时确认并扣分。
  if (await settleOfficialManualRedeem(ctx, event, groupId, userId)) return;

  // 新成员验证期间，其消息只作为算术答案处理，不执行签到/兑换等指令。
  if (await processPendingVerification(ctx, event, text, groupId, userId)) return;

  const normalized = text.trim().replace(/^\//, '');
  if (normalized === '帮助' || normalized.toLowerCase() === 'help') {
    await sendReply(ctx, event,
      `群卫士指令：\n签到 - 每天领取 ${SETTINGS.pointsPerCheckin} 积分\n积分 / 查积分 - 查询余额\n兑换管理员 - 消耗 ${SETTINGS.adminCost} 积分申请/兑换管理员\n帮助 - 查看指令`);
    return;
  }

  if (normalized === '签到') {
    await handleCheckin(ctx, event, groupId, userId);
    return;
  }

  if (normalized === '积分' || normalized === '查积分') {
    const rec = getUserRecord(groupId, userId);
    const pendingText = rec.adminRedeemRequested ? '\n管理员兑换申请：等待群主手动授予' : '';
    await sendReply(ctx, event, `当前积分：${rec.points}\n兑换管理员需要：${SETTINGS.adminCost} 积分${pendingText}`);
    return;
  }

  if (normalized === '兑换管理员') {
    await handleRedeem(ctx, event, groupId, userId);
  }
}

function approvalDecision(kind) {
  const config = SETTINGS.joinApproval ?? {};
  if (config.enabled === false) return 'manual';
  const raw = kind === 'invite' ? config.inviteDecision : config.addDecision;
  const value = String(raw ?? 'manual').toLowerCase();
  return ['approve', 'reject', 'manual'].includes(value) ? value : 'manual';
}

function normalizeJoinPassword(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .replace(/^入群密码\s*[:：]?\s*/i, '')
    .replace(/^密码\s*[:：]?\s*/i, '')
    .replace(/\s+/g, '')
    .toLocaleLowerCase();
}

function extractJoinRequestMessages(event, payload = event) {
  const keys = new Set([
    'comment', 'verify_info', 'message', 'apply_message', 'application_message',
    'join_request_comment', 'join_reason', 'reason', 'request_message',
    'application_reason', 'apply_reason', 'description', 'msg', 'content',
  ]);
  const found = [];
  const visited = new Set();
  const walk = (value, depth = 0) => {
    if (!value || typeof value !== 'object' || depth > 5 || visited.has(value)) return;
    visited.add(value);
    if (Array.isArray(value)) {
      for (const item of value) walk(item, depth + 1);
      return;
    }
    for (const [key, item] of Object.entries(value)) {
      if (keys.has(String(key).toLowerCase()) && typeof item === 'string' && item.trim()) {
        found.push(item);
      } else if (item && typeof item === 'object') {
        // 官方事件有时会把申请详情包在 data/request/join_request 等对象内。
        walk(item, depth + 1);
      }
    }
  };
  walk(payload);
  if (event !== payload) walk(event);
  return [...new Set(found)];
}

function checkJoinRequestPassword(event, payload = event) {
  const config = SETTINGS.joinPassword ?? {};
  if (config.enabled === false) return { enabled: false, accepted: true, suppliedLength: 0 };
  const messages = extractJoinRequestMessages(event, payload).map(normalizeJoinPassword).filter(Boolean);
  const accepted = (Array.isArray(config.accepted) ? config.accepted : [])
    .map(normalizeJoinPassword)
    .filter(Boolean);
  // 安全默认：密码审核开启但未配置任何密码时，一律视为不匹配，绝不自动放行。
  if (accepted.length === 0) {
    return { enabled: true, accepted: false, suppliedLength: messages.reduce((max, message) => Math.max(max, message.length), 0) };
  }

  // 申请理由可能包含说明文字（例如“入群密码：xxxx”），不再要求整段文本必须等于密码。
  // 对每条候选申请信息做精确或包含匹配，同时保留大小写/空白归一化。
  const matched = accepted.some(password => messages.some(message =>
    message === password || message.includes(password)
  ));
  const suppliedLength = messages.reduce((max, message) => Math.max(max, message.length), 0);
  return { enabled: true, accepted: matched, suppliedLength };
}

async function handleOnebotJoinRequest(ctx, event) {
  if (event?.post_type !== 'request' || event?.request_type !== 'group') return false;
  const subtype = String(event?.sub_type ?? 'add').toLowerCase();
  if (subtype !== 'add' && subtype !== 'invite') return false;
  const passwordCheck = subtype === 'add' ? checkJoinRequestPassword(event) : { enabled: false, accepted: true };
  const flag = String(event?.flag ?? '').trim();
  if (!flag) {
    ctx.logger?.warn?.(`${PLUGIN_TAG} 收到 OneBot 入群请求，但缺少 flag，无法审批`);
    return true;
  }
  const decision = passwordCheck.enabled
    ? (passwordCheck.accepted ? 'approve' : 'reject')
    : approvalDecision(subtype);
  if (decision === 'manual') {
    ctx.logger?.info?.(`${PLUGIN_TAG} OneBot 入群${subtype === 'invite' ? '邀请' : '申请'}待人工审核：群=${event.group_id ?? '?'}，用户=${event.user_id ?? '?'}`);
    return true;
  }
  const approve = decision === 'approve';
  const params = {
    flag,
    sub_type: subtype,
    approve,
  };
  if (!approve) params.reason = passwordCheck.enabled && !passwordCheck.accepted
    ? String(SETTINGS.joinPassword?.rejectReason ?? '入群密码错误或未填写，请填写正确密码后重新申请。')
    : String(SETTINGS.joinApproval?.rejectReason ?? '暂不接受该入群申请');
  try {
    await ctx.actions.call('set_group_add_request', params);
    ctx.logger?.info?.(`${PLUGIN_TAG} OneBot 入群${subtype === 'invite' ? '邀请' : '申请'}已自动${approve ? '同意' : '拒绝'}：群=${event.group_id ?? '?'}，用户=${event.user_id ?? '?'}`);
  } catch (err) {
    ctx.logger?.error?.(`${PLUGIN_TAG} OneBot 入群申请自动审批失败：${err?.message ?? err}`);
  }
  return true;
}

async function handleOfficialJoinRequest(ctx, event) {
  if (event?.t !== 'GROUP_JOIN_REQUEST') return false;
  // 官方事件由 GROUP_JOIN_REQUEST 上报，不支持通过 event_id 被动回复；审批必须走群管理 API。
  const payload = event?.d && typeof event.d === 'object'
    ? event.d
    : (event?.data && typeof event.data === 'object' ? event.data : event);
  const groupId = String(payload?.group_openid ?? event?.group_openid ?? '').trim();
  const memberId = String(payload?.member_openid ?? event?.member_openid ?? '').trim();
  const requestId = String(payload?.join_request_id ?? event?.join_request_id ?? '').trim();
  if (payload?.auto_approved || event?.auto_approved) {
    ctx.logger?.info?.(`${PLUGIN_TAG} QQ 官方入群申请已由平台策略自动审批，跳过重复处理`);
    return true;
  }
  if (!groupId || !memberId || !requestId) {
    ctx.logger?.warn?.(`${PLUGIN_TAG} 收到 QQ 官方 GROUP_JOIN_REQUEST，但缺少 group_openid/member_openid/join_request_id，无法自动审批`);
    return true;
  }
  const passwordCheck = checkJoinRequestPassword(event, payload);
  const decision = passwordCheck.enabled
    ? (passwordCheck.accepted ? 'approve' : 'reject')
    : approvalDecision('add');
  if (decision === 'manual') {
    ctx.logger?.info?.(`${PLUGIN_TAG} QQ 官方入群申请待人工审核：群=${groupId}，用户=${memberId}`);
    return true;
  }
  const approve = decision === 'approve';
  const body = {
    op: approve ? 'approve' : 'decline',
    join_request_id: requestId,
  };
  if (!approve) body.reject_reason = passwordCheck.enabled && !passwordCheck.accepted
    ? String(SETTINGS.joinPassword?.rejectReason ?? '入群密码错误或未填写，请填写正确密码后重新申请。')
    : String(SETTINGS.joinApproval?.rejectReason ?? '暂不接受该入群申请');
  try {
    await ctx.actions.call(
      `/v2/groups/${encodeURIComponent(groupId)}/approval_join_request/${encodeURIComponent(memberId)}`,
      body,
    );
    ctx.logger?.info?.(`${PLUGIN_TAG} QQ 官方入群申请已自动${approve ? '同意' : '拒绝'}：群=${groupId}，用户=${memberId}`);
  } catch (err) {
    ctx.logger?.error?.(`${PLUGIN_TAG} QQ 官方入群申请自动审批失败（请确认已订阅 GROUP_JOIN_REQUEST 且机器人是群管理员）：${err?.message ?? err}`);
  }
  return true;
}

async function plugin_init(ctx) {
  loadStore(ctx);
  ctx.logger?.info?.(`${PLUGIN_TAG} v1.1.6 已加载；协议=${ctx.frameworkEnv?.protocol ?? 'unknown'}；入群密码审核=${SETTINGS.joinPassword?.enabled !== false ? '开启' : '关闭'}；入群申请自动审批=${SETTINGS.joinApproval?.enabled !== false ? '开启' : '关闭'}；默认策略=${SETTINGS.joinApproval?.addDecision ?? 'approve'}；每日签到 +${SETTINGS.pointsPerCheckin}；管理员兑换 ${SETTINGS.adminCost} 积分；数据文件=${storeFile}`);
}

async function plugin_onmessage(ctx, event) {
  try {
    await handleGroupMessage(ctx, event);
  } catch (err) {
    ctx.logger?.error?.(`${PLUGIN_TAG} 消息处理失败：${err?.stack ?? err?.message ?? err}`);
  }
}

async function plugin_onevent(ctx, event) {
  try {
    if (!event) return;
    const protocol = protocolOf(ctx, event);
    if (protocol === 'qq_official') {
      if (await handleOfficialJoinRequest(ctx, event)) return;
      if (event.t === 'GROUP_MEMBER_ADD') {
        await beginVerification(ctx, event.group_openid, event.member_openid, event.member_nickname ?? event.username ?? '新成员');
        return;
      }
      if (event.t === 'GROUP_MEMBER_REMOVE') {
        const key = storeKey(event.group_openid, event.member_openid);
        if (store.pending[key]) {
          delete store.pending[key];
          saveStore();
        }
      }
      return;
    }

    if (await handleOnebotJoinRequest(ctx, event)) return;

    if (event.post_type === 'notice' && event.notice_type === 'group_increase') {
      if (String(event.user_id) === String(event.self_id)) return;
      await beginVerification(ctx, event.group_id, event.user_id, event.nickname ?? '新成员');
      return;
    }

    if (event.post_type === 'notice' && event.notice_type === 'group_decrease') {
      const key = storeKey(event.group_id, event.user_id);
      if (store.pending[key]) {
        delete store.pending[key];
        saveStore();
      }
    }
  } catch (err) {
    ctx.logger?.error?.(`${PLUGIN_TAG} 事件处理失败：${err?.stack ?? err?.message ?? err}`);
  }
}

async function plugin_cleanup(ctx) {
  try {
    saveStore();
  } catch (err) {
    ctx.logger?.error?.(`${PLUGIN_TAG} 保存数据失败：${err?.message ?? err}`);
  }
  officialReplySeq.clear();
  storeFile = '';
  store = { users: {}, pending: {} };
  ctx.logger?.info?.(`${PLUGIN_TAG} 已卸载，数据已保存`);
}

export { plugin_init, plugin_onmessage, plugin_onevent, plugin_cleanup };
