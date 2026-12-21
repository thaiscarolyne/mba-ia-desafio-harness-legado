import { env } from '../config/env'
import { classifyTicket } from '../integrations/ai-client'
import { ticketRepository } from '../repositories/ticket-repository'

const interval = env.TRIAGE_INTERVAL_MS

async function runOnce() {
  const tickets = await ticketRepository.listPendingTriage(10)

  for (const ticket of tickets) {
    try {
      const result = await classifyTicket(ticket)
      await ticketRepository.markTriageDone(ticket.id, result.category, result.priority)
      console.log(`chamado ${ticket.id} triado: ${result.category}/${result.priority}`)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.log(`falha na triagem do chamado ${ticket.id}: ${message}`)
      await ticketRepository.markTriageFailed(ticket.id)
    }
  }
}

async function loop() {
  try {
    await runOnce()
  } catch (err) {
    console.log('erro no worker', err)
  }
  setTimeout(loop, interval)
}

console.log(`worker de triagem rodando a cada ${interval}ms`)
loop()
