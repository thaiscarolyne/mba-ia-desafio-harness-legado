import { env } from './config/env'
import { buildApp } from './composition'

const app = buildApp()

app.listen(env.PORT, () => {
  console.log(`API ouvindo na porta ${env.PORT}`)
})
