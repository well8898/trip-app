# 출장 여비 청구 (화면)

한국승강기안전공단노동조합 출장 여비 청구 앱의 화면 파일입니다. Cloudflare로 공개됩니다.

- 직원 앱: `public/app/`
- 담당자 화면: `public/admin/`
- Cloudflare에 `public/` 폴더만 올라감 (`wrangler.jsonc`)

서버(데이터·계산·청구서 PDF)는 Supabase에 있고, 이 저장소에는 비밀 값이 없습니다.
`app/config.js`의 키는 공개용 키이며, 실제 권한은 로그인과 서버 보안 규칙이 정합니다.
