# 群卫士｜入群密码审核、入群算术验证与积分签到

Kakake 双生插件，目录名必须保留 `sssx-plugin-` 前缀。v1.1.6 在 v1.0.0 基础上增加入群申请密码审核和入群后独立算术验证，一份代码兼容 OneBot 11 和 QQ 官方机器人。

## 功能

1. **入群申请密码审核**：申请人必须在入群申请理由/验证消息中填写 `普罗才不会兽化人类`；只有完全匹配该密码（允许申请文本中包含密码）才自动批准，错误或未填写则自动拒绝。
2. **OneBot 邀请审批**：对 `sub_type=invite` 的邀请事件按独立策略处理。
3. **新成员入群后验证**：成员实际入群后，自动发送加、减或乘法算术题。
4. **入群后的第二阶段验证**：新成员只能回复算术题正确数字（纯数字或 `答案 12` 格式）；申请密码不再作为入群后的验证答案。
5. 答案正确：解除验证并发送欢迎消息。
6. 答案错误：自动尝试移出群聊；如果机器人缺少踢人权限，会锁定该成员验证状态并在其下次发言时重试。
7. 每天发送 `签到` 可领取 10 积分；同一用户同一群每天只能签到一次。
8. 发送 `积分` 或 `查积分` 查询余额。
9. 达到 1000 积分后发送 `兑换管理员`。

## 入群密码审核策略

申请密码由管理员在 `index.mjs` 的 `SETTINGS.joinPassword.accepted` 中自定义。OneBot 从 `comment` 等申请文本字段读取；QQ 官方从 `verify_info` 等申请验证信息字段读取。
自定义方式
打开 index.mjs，修改：
可以设置一个或多个密码。
任意一个正确即可批准入群。
密码错误或未填写则拒绝。
密码列表为空但审核仍开启时，所有申请均拒绝（安全失败关闭）；如需关闭密码审核，必须显式设置 `enabled: false`，并按人工审核策略处理。
入群后的算术验证保持不变。
例如：

```js
joinPassword: {
  enabled: true,
  accepted: ['你的自定义密码', '第二个可选密码'],
  rejectReason: '密码错误，请重新申请。',
},
```

申请人填写列表中的任意一个密码即可自动批准；密码错误或未填写则自动拒绝。支持配置多个密码。将 `accepted` 留空为 `[]` 时关闭密码门槛，申请改按普通审批策略处理。密码仅在申请阶段检查，不会用于入群后的算术验证。

配置位于 `index.mjs` 顶部：

```js
joinPassword: {
  enabled: true,
  accepted: ['普罗才不会兽化人类'], // 留空且 enabled=true 时全部拒绝
  rejectReason: '入群密码错误或未填写，请填写正确密码后重新申请。',
},
```

将 `enabled` 设为 `false` 可关闭密码门槛；未配置普通审批策略时默认转人工审核，不会自动同意。

## 普通审批策略

打开 `index.mjs` 顶部的 `SETTINGS.joinApproval`：

```js
joinApproval: {
  enabled: true,
  addDecision: 'manual',    // approve 自动同意；reject 自动拒绝；manual 不自动处理
  inviteDecision: 'manual', // OneBot 邀请：approve / reject / manual
  rejectReason: '暂不接受该入群申请',
},
```

- 密码审核开启时，只有填写正确密码的申请才会自动同意；关闭密码审核后，才使用 `addDecision` 普通策略。
- 如果要自动拒绝，将 `addDecision` 改为 `reject`。
- 如果希望人工审核，将 `addDecision` 改为 `manual`，或将 `enabled` 设为 `false`。
- `inviteDecision` 仅用于 OneBot 的群邀请事件；QQ 官方当前按 `GROUP_JOIN_REQUEST` 新成员申请事件处理。
- 配置修改后重载插件生效。

## 平台差异与权限

### OneBot 11

- 入群申请/邀请事件：`post_type=request`、`request_type=group`、`sub_type=add|invite`，需要事件中的 `flag`。
- 审批动作：`set_group_add_request`，传入 `flag`、`sub_type`、`approve`；拒绝时附带 `reason`。
- 成员实际入群事件：`notice_type=group_increase`。
- 答错移出：`set_group_kick`。
- 管理员兑换：`set_group_admin` 自动授予。
- 机器人必须具有相应群管理权限。

### QQ 官方机器人

- 入群申请事件：`GROUP_JOIN_REQUEST`。需在 QQ 开放平台订阅对应群事件；通常要求机器人在群内具有群管理员身份才能收到申请事件/执行审批。
- 审批动作：`POST /v2/groups/{group_openid}/approval_join_request/{member_openid}`，请求体使用 `op: approve|decline` 和 `join_request_id`；拒绝时附带 `reject_reason`。
- 已由平台自动审批策略处理的事件（带 `auto_approved`）会跳过，避免重复审批。
- 成员实际入群事件：`GROUP_MEMBER_ADD`；这与申请事件是两种不同事件。成员入群后仍会进入本插件原有算术验证流程。
- 答错移出：`/v2/groups/{group_openid}/batch_remove_members`。须开通“移除群成员”权限，并由群主在群设置中授予。
- QQ 官方机器人暂不提供设置/取消群管理员接口，因此 `兑换管理员` 会登记申请，不会自动授予。请群主手动设置为管理员；申请人之后再次发言，插件会确认其 `member_role` 已变为 `admin`，再扣除 1000 积分。

## 安装

1. 将整个 `sssx-plugin-group-guardian` 文件夹放入 Kakake 项目的 `plugins/` 目录。
2. 在控制台开启插件总开关。
3. 在目标机器人连接的插件开关中启用本插件。
4. OneBot 确认上报 `request` 事件，并允许调用 `set_group_add_request`。
5. QQ 官方确认已订阅 `GROUP_JOIN_REQUEST`，且机器人具备群管理审批权限。
6. 成员实际入群后，确认验证题发送、正确答案通过、错误答案移出。

## 参数修改

```js
const SETTINGS = {
  pointsPerCheckin: 10,
  adminCost: 1000,
  challengeMin: 2,
  challengeMax: 20,
  joinPassword: {
    enabled: true,
    accepted: ['普罗才不会兽化人类'], // 留空且 enabled=true 时全部拒绝
    rejectReason: '入群密码错误或未填写，请填写正确密码后重新申请。',
  },
  joinApproval: {
    enabled: true,
    addDecision: 'manual',
    inviteDecision: 'manual',
    rejectReason: '暂不接受该入群申请',
  },
};
```

## 数据与隔离

积分、签到日期、待验证用户和官方管理员兑换申请写入 `ctx.dataPath/group-guardian.json`。Kakake 会按连接账号隔离 `dataPath`，所以不同机器人账号的数据互不混用。卸载/重载时也会保存数据。

## 规则说明

- 积分按“群 + 用户”分别计算，不跨群通用。
- 新用户验证题由插件随机生成；答题人必须是该题对应的新成员，其他群成员代答无效。入群申请密码与入群后的算术验证完全独立；入群后只接受该成员算术题的正确数字答案。
- 验证期间，该成员的消息只当作答案处理，不会执行签到等指令。
- 不会因新成员暂时不答题而自动踢人；只在其提交错误答案时尝试踢出。
- 自动审批只处理申请事件；成员入群后的算术验证仍独立执行。
- 自动审批接口需要平台权限；如果权限、事件订阅或接口字段不符合要求，插件会记录错误日志，不会把失败伪报为成功。


## v1.1.4 密码校验修复

- 申请理由支持包含密码的完整句子，不再要求整段内容必须与密码完全相同。
- 扩展读取嵌套申请信息字段，兼容不同协议的事件包装结构。
- 统一处理全角字符、前后空白、换行及零宽字符。
- 日志不输出用户提交的密码明文。


## v1.1.6 修复说明

- 设置入群密码为 `普罗才不会兽化人类`。
- 密码审核开启但密码列表为空时改为拒绝所有申请，防止空配置绕过验证。
- 关闭密码审核后，未显式配置普通审批策略时默认人工审核，不再默认自动同意。
- 插件版本号与启动日志更新为 v1.1.6。
