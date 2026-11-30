# WAHA 全部功能清单（公司 WAHA，版本 2026.10.1，共 196 个接口）

2026-11-30 Claude 从 公司 WAHA 接口页（地址见本机记录，不放公开仓库） 的接口页读出来的（只读，没有调用接口）。
标记：✅ 已经有 · 👍 建议加 · ⚪ 可以以后加 · ❌ 不建议

| 分组 | 数量 | 包括什么 | 我们 |
|---|---|---|---|
| Pairing 配对 | 7 | 扫码、用验证码配对、通行密钥配对、会话截图 | ✅ 扫码；👍 加"用验证码配对"（不方便扫码时输入 8 位码） |
| Api Keys 钥匙 | 6 | 建 / 改 / 删钥匙、只能下载媒体的钥匙、只能控制的钥匙 | ✅ 每个号已经有专用钥匙（服务器内部用，不放页面） |
| Sessions 会话 | 15 | 建 / 启动 / 停止 / 重启 / 退出 / 删除会话、会话信息 | ✅ 绑定、解绑、状态 |
| Profile 我的资料 | 5 | 看自己资料、改名字、改简介、改 / 删头像 | ❌ 手机上改就行 |
| Chatting 发消息 | 26 | 文字、图片、文件、语音、视频、贴纸、链接预览、按钮、列表、转发、已读、正在输入、表情回应、星标、投票、位置、联系人名片、回复、查号码状态 | ✅ 文字 / 图片 / 文件 / 语音；👍 视频、转发、已读、正在输入、表情回应、回复、位置、联系人名片、星标；⚪ 投票；❌ 按钮 / 列表（新版 WhatsApp 经常不显示） |
| Chats 对话 | 16 | 对话列表、概览、删除对话、对话头像、消息、清空、标已读、按 id 取消息、删除消息、编辑消息、置顶 / 取消置顶消息、归档 / 取消归档、标未读 | ✅ 列表、消息；👍 对话头像、标已读 / 未读、撤回（删除）、编辑、置顶消息、归档；❌ 清空整个对话、删除整个对话 |
| Calls 通话 | 1 | 拒接来电 | ✅（来电记录 + 拒接）。**没有拨出电话的接口** |
| Channels 频道 | 14 | 频道的建 / 删 / 关注 / 搜索 | ❌ 用不上 |
| Status 动态 | 6 | 发文字 / 图片 / 语音 / 视频动态、删除 | ❌ 群发性质，容易被封号 |
| Labels 标签 | 7 | 标签的建 / 改 / 删、给对话贴标签、按标签找对话 | ✅ 标签存在我们系统；👍 Business 号同步到手机（只有 Business 号有） |
| Contacts 联系人 | 13 | 全部联系人、资料、**查号码有没有 WhatsApp**、简介、头像、拉黑 / 取消拉黑、新建或修改联系人、内部编号转换 | 👍 查号码、头像、简介、存进手机通讯录；❌ 拉黑 |
| Groups 群 | 39 | 建群、群列表、群资料、用邀请码进群、退群、删群、群头像、群名、群简介、谁能发消息 / 改资料、入群审批、邀请码、成员列表、加人、踢人、设 / 撤管理员、成员备注 | ✅ 看群、发群消息；👍 建群、加人 / 踢人、改群名 / 简介、邀请链接、设管理员；⚪ 入群审批、发言权限 |
| Presence 在线状态 | 4 | 设自己在线、看对方在线 / 正在输入 | 👍 显示客户"在线 / 正在输入" |
| Events 事件消息 | 1 | 发活动邀请（WhatsApp 日历活动） | ⚪ 可以用来约客户开会 |
| Observability 运行监控 | 10 | 服务器健康、版本、日志等 | ❌ 负责人管服务器用 |
| Media 媒体转换 | 2 | 把语音 / 视频转成 WhatsApp 格式 | ✅ 发语音、视频时内部用 |
| Apps 插件 | 7 + 17 | Chatwoot 等插件管理、阿根廷 / 巴西 / 墨西哥等号码格式、MCP | ❌ 我们网站自己就是客服系统 |

注意：不同引擎（WEBJS / NOWEB / GOWS）能用的功能不一样，做之前要确认公司 WAHA 用的是哪个引擎、每个功能能不能用。

---

# 附：196 个接口完整列表（公司 WAHA 2026.10.1，2026-11-30 抄录）

`{session}` = 员工的 WhatsApp 会话名；`{chatId}` = 对方号码@c.us 或群号@g.us。以后开发 WhatsApp 功能先查这里，再查 WAHA 官方文档确认引擎是否支持。

## Pairing 配对
GET /api/{session}/auth/qr · POST /api/{session}/auth/request-code · GET /api/{session}/auth/passkey/challenge · POST /api/{session}/auth/passkey · GET /api/{session}/auth/passkey/confirmation · POST /api/{session}/auth/passkey/confirm · GET /api/screenshot

## Api Keys 钥匙
POST /api/keys · GET /api/keys · POST /api/keys/media · POST /api/keys/control · PUT /api/keys/{id} · DELETE /api/keys/{id}

## Sessions 会话
GET /api/sessions · POST /api/sessions · GET/PUT/DELETE /api/sessions/{session} · GET /api/sessions/{session}/me · GET /api/sessions/{session}/capping（新对话发送配额）· GET /api/sessions/{session}/timelock（主动联系锁定状态）· POST /api/sessions/{session}/start · stop · logout · restart · POST /api/sessions/start · /api/sessions/stop · /api/sessions/logout

## Profile 我的资料
GET /api/{session}/profile · PUT /api/{session}/profile/name · PUT /api/{session}/profile/status · PUT/DELETE /api/{session}/profile/picture

## Chatting 发消息
POST /api/sendText（也有 GET）· sendImage · sendFile · sendVoice · sendVideo · sendSticker · send/link-custom-preview · sendButtons · sendList · forwardMessage · sendSeen · startTyping · stopTyping · PUT /api/reaction · PUT /api/star · POST sendPoll · sendPollVote · sendLocation · sendContactVcard · send/buttons/reply · GET /api/messages · GET /api/checkNumberStatus · POST /api/reply（已弃用，发送时用 reply_to）· sendLinkPreview（已弃用）· GET /api/{session}/new-message-id

## Chats 对话
GET /api/{session}/chats · GET/POST /api/{session}/chats/overview · DELETE /api/{session}/chats/{chatId} · GET …/chats/{chatId}/picture · GET/DELETE …/chats/{chatId}/messages · POST …/messages/read · GET/DELETE/PUT …/messages/{messageId} · POST …/messages/{messageId}/pin · unpin · POST …/chats/{chatId}/archive · unarchive · unread

## Calls 通话
POST /api/{session}/calls/reject（只有拒接，**没有拨打**）

## Channels 频道
GET/POST /api/{session}/channels · DELETE/GET …/channels/{id} · GET …/{id}/messages/preview · POST …/{id}/follow · unfollow · mute · unmute · POST …/channels/search/by-view · by-text · GET …/search/views · countries · categories

## Status 动态
POST /api/{session}/status/text · image · voice · video · delete · GET …/status/new-message-id

## Labels 标签（Business 号）
GET/POST /api/{session}/labels · PUT/DELETE …/labels/{labelId} · GET/PUT …/labels/chats/{chatId} · GET …/labels/{labelId}/chats

## Contacts 联系人
GET /api/contacts/all · GET /api/contacts · GET /api/contacts/check-exists · GET /api/contacts/about · GET /api/contacts/profile-picture · POST /api/contacts/block · unblock · GET /api/{session}/contacts/{id} · PUT /api/{session}/contacts/{chatId} · GET /api/{session}/lids · lids/count · lids/{lid} · lids/pn/{phoneNumber}

## Groups 群
POST/GET /api/{session}/groups · GET …/groups/join-info · POST …/groups/join · GET …/groups/count · POST …/groups/refresh · GET/DELETE …/groups/{id} · POST …/{id}/leave · GET/PUT/DELETE …/{id}/picture · PUT …/{id}/description · PUT …/{id}/subject · GET/PUT …/{id}/settings/security/info-admin-only · messages-admin-only · member-add-mode · member-share-history-mode · membership-approval · GET …/{id}/participants/join-requests · POST …/join-requests/approve · reject · GET …/{id}/invite-code · POST …/invite-code/revoke · GET …/{id}/participants · GET …/participants/v2 · GET …/participants/v2/tags · GET/PUT …/participants/v2/tags/my · GET …/participants/v2/tags/{participantId} · POST …/{id}/participants/add · remove · POST …/{id}/admin/promote · demote

## Presence 在线状态
POST/GET /api/{session}/presence · GET …/presence/{chatId} · POST …/presence/{chatId}/subscribe

## Events 活动消息
POST /api/{session}/events

## Observability 运行监控
GET /ping · /health · /api/server/version · /api/server/environment · /api/server/status · POST /api/server/stop · GET /api/server/debug/cpu · heapsnapshot · browser/trace/{session} · GET /api/version

## Media 媒体转换
POST /api/{session}/media/convert/voice · convert/video

## Apps 插件
GET/POST /api/apps · GET/PUT/DELETE /api/apps/{id} · POST /api/apps/{id}/purge · POST /api/apps/{app}/{session}/purge · POST /mcp · 号码格式插件（Argentina / Brazil / Mexico / 通用）各 4 个：GET …/{session}/cache/memory · cache/db · cache/stats · DELETE cache/purge
