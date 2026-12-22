const apiUrl = import.meta.env.VITE_API_URL

if (typeof apiUrl !== 'string' || apiUrl.length === 0) {
  throw new Error('VITE_API_URL não configurada. Rode bash scripts/up.sh')
}

export const env = {
  apiUrl,
}
