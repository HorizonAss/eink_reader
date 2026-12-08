# 维护速查

## GitHub

- 仓库：<https://github.com/HorizonAss/eink_reader>
- 在线：<https://horizonass.github.io/eink_reader/>
- Pages 设置：`Settings → Pages → Deploy from a branch → main / (root)`
- 改了 `src/` 后先构建，再提交：

```bash
node build.mjs
```

- 只改 `index.html` 也可以，但下次构建会覆盖。
- 本机 `github.com:443` 不通时，可直接在 GitHub 网页编辑 / 上传文件。

## Supabase

1. 新建项目，记下：
   - Project URL
   - anon public key
2. 在 `SQL Editor` 里运行 [supabase/schema.sql](supabase/schema.sql)。
3. `Authentication → Users` 创建一个邮箱 + 密码账号（建议勾选 Auto Confirm）。
4. 把 URL 和 anon key 填进 `src/65-supabase-config.js`：

```js
url: 'https://xxxx.supabase.co',
anonKey: 'eyJ...'
```

5. 重新构建并提交：

```bash
node build.mjs
```

6. Storage 里应出现私有桶 `books`；文件路径是 `<user_id>/<hash>.<ext>`。

## 安全

- anon key 可以公开；**service_role key 绝对不能**放进前端或 GitHub。
- 不要把数据库密码、service_role、SMTP 密码写进代码。
- 桶 `books` 保持 private，RLS 已限制每个用户只能访问自己的目录。

## 备份

- Supabase：`Database → Backups`；重要书可同时保留本地原始文件。
- 免费项目长期不使用可能会暂停，登录 Supabase 控制台恢复即可。

## 当前 Supabase 配置

- URL：`https://dtvjqvhdcyqmkuunjnjo.supabase.co`
- anon key：见 `src/65-supabase-config.js`
- 账号：在 `Authentication → Users` 创建（邮箱 + 密码，建议 Auto Confirm）
