# X² 真实接口

统一 API 基址 `/api`，认证头 `Authorization: Bearer <token>`。响应沿用 `{success:true,data}` / `{success:false,message}`，错误使用 HTTP 状态码。所有 JSON 字段使用 camelCase。

## 认证

- `POST /auth/login`：`{email,password}`，既有账号接口；成功取 token，随后必须调用面经 `/me`，不能凭邮箱判断权限。
- `POST /mianjing/auth/guest`：公开，无账号参数；返回 `{token,expiresIn:3600}`。配置缺失／过短或与其他产品密钥相同返回 503。
- `GET /mianjing/me`：`{role:'admin'|'guest',user:{id,email,username}|null,isAdmin,canEdit}`。其他产品普通账号返回 403；无效／过期返回 401。

## 读取

- `GET /mianjing/questions?search=&category=&company=&mastery=&organized=&sort=&page=&pageSize=`
  - company 为 UUID；organized 为 true／false，sort 为 priority／count／updated，pageSize 为 10／20／50，默认 20。
  - 返回 `{items,total,page,pageSize,usedCompanyIds}`，服务端校正越界页码。
  - 题目：`id,title,category,tags,companyIds,companies,priority,mastery,organized,baseCount,recordCount,totalCount,createdAt,updatedAt`。不返回问法正文。
- `GET /mianjing/questions/:id`：`{question,occurrences}`。
  - 记录：`id,questionId,companyId,company,content,createdAt,recruitmentType,round`，后两项可为 null。
- `GET /mianjing/company-catalog`：`{items:[{id,name,palette,sortOrder,enabled}]}`。不使用别名或版本号。

## 管理员写入

| 方法   | 路径（均以 /mianjing 为前缀） | 内容                                                                                                         |
| ------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------ |
| POST   | /questions                    | title、category、tags、priority、mastery、organized；source 可选，填写时含 companyId、recruitmentType、round |
| PATCH  | /questions/:id                | 标准题目信息，不发送旧答案                                                                                   |
| PATCH  | /questions/:id/meta           | 按需提交 companyIds、mastery、organized、totalCount                                                          |
| POST   | /questions/:id/occurrences    | companyId、content，两项必填                                                                                 |
| PATCH  | /occurrences/:id              | content，可留空；创建时间保持不变                                                                            |
| PUT    | /company-catalog              | items 全量配置，每项 id、name、palette、enabled，数组顺序为显示顺序                                          |
| DELETE | /questions/:id                | 题目及出现记录直接删除                                                                                       |
| DELETE | /occurrences/:id              | 单条记录直接删除                                                                                             |

总次数 = baseCount + recordCount。修改总次数不能低于 recordCount，只调整 baseCount。标签独立于来源；新增记录自动补入对应标签。停用公司保留已有引用，但不能新选。

不使用 snapshot、experiences、备份、重置或回收站接口。游客写入全部 403。服务端关联写入和删除均在事务中完成。

## X² 备忘录

登录账号通过 `/api/mianjing/memos` 读写，后端需要声明 `memos-v1`。游客只用 `x2.memos.v1.guest`。已有的账号本地便签保持原样，不上传、不删除。接口不可用时显示重试提示，避免混入其他来源的数据。

- GET 列表使用 `page`、`pageSize`、`keyword`、`sort` 和 `archived`。桌面每页 12 张、手机 6 张，已撕下抽屉独立分页。账号和查询参数共同区分缓存。
- POST 新建与 PATCH 编辑提交 `content`，仅含标题、模式、颜色和各行。已有便签的所有写操作原样回传服务器的毫秒级 UTC `updatedAt`，包括 DELETE 请求体。
- PATCH `/:id/position` 使用从 0 开始的全局位置。POST `/:id/archive` 撕下，POST `/:id/restore` 传 `placement`，撤销使用 `original`，从抽屉贴回使用 `first`。之后刷新受影响的页及其版本。
- 编辑遇到版本冲突时保留草稿，GET `/:id` 获取最新内容。用户可核对后确认覆盖或另存一张。被撕下、被删除或无法读取的便签只能另存。
