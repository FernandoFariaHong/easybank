// O painel chama /api/...; o dev-server do Angular repassa para a API Node (evita CORS)
export default {
  '/api': {
    target: process.env.API_URL ?? 'http://localhost:3000',
    pathRewrite: { '^/api': '' },
    changeOrigin: true,
  },
};
