# Sentinella — Controle de Portaria & Frota

Sistema PWA de controle de portaria industrial, ponto por QR Code, gestão de frota e patrimônio, liberação de peças/NF e registro de terceiros com auditoria em tempo real no Firebase Firestore.

## Scripts disponíveis

- `npm install` — Instala as dependências do projeto (requer Node.js >= 20.19 ou 22+)
- `npm run dev` — Inicia o servidor de desenvolvimento
- `npm run lint` — Executa a verificação de tipos TypeScript (`tsc --noEmit`)
- `npm run build` — Gera o build de produção em `dist/`
- `npm run preview` — Visualiza o build de produção localmente

## Como subir para o GitHub

```bash
git init
git add .
git commit -m "Versão inicial - Sentinela Portaria Industrial & Frota"
git branch -M main
git remote add origin https://github.com/SEU_USUARIO/SEU_REPOSITORIO.git
git push -u origin main
```

## Deploy no Netlify

O projeto já inclui `netlify.toml` e `public/_redirects` configurados para SPA e PWA:

- **Build command:** `npm run build`
- **Publish directory:** `dist`
- **Node version:** `22` (definida automaticamente em `netlify.toml`)

## Checklist no Console do Firebase (Produção)

1. **Domínios autorizados (obrigatório para Login com Google no Netlify):**
   - Acesse **Firebase Console > Authentication > Settings > Authorized domains**
   - Adicione o domínio gerado pelo Netlify (ex.: `seu-site.netlify.app` e seu domínio personalizado, se houver).
2. **Provedores de login:**
   - Em **Authentication > Sign-in method**, mantenha **Google** e **E-mail/senha** ativados (necessário para o login de porteiros/RH por CPF ou e-mail e senha).
3. **Regras do Firestore:**
   - As regras estão definidas em `firestore.rules`. Revise-as antes de compartilhar o aplicativo amplamente.
