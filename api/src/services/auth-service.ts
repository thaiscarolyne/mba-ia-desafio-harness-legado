import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { HttpError } from '../domain/errors'
import { Role } from '../domain/ticket'
import { UserRepository } from '../repositories/user-repository'

export class EmailTakenError extends Error {}
export class InvalidCredentialsError extends Error {}

export const registerSchema = z.object({
  name: z.string().trim().min(1, 'Nome é obrigatório'),
  email: z.string().trim().toLowerCase().email('E-mail inválido'),
  password: z.string().min(8, 'A senha precisa ter pelo menos 8 caracteres'),
})

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase(),
  password: z.string(),
})

type PublicUser = {
  id: string
  name: string
  email: string
  role: Role
}

function serializeUser(user: { id: string; name: string; email: string; role: string }): PublicUser {
  return { id: user.id, name: user.name, email: user.email, role: user.role as Role }
}

export class AuthService {
  constructor(private users: UserRepository) {}

  async register(input: z.infer<typeof registerSchema>) {
    const existing = await this.users.findByEmail(input.email)
    if (existing) throw new EmailTakenError('E-mail já cadastrado')
    const passwordHash = await bcrypt.hash(input.password, 10)
    const user = await this.users.create({ name: input.name, email: input.email, passwordHash, role: 'customer' })
    return serializeUser(user)
  }

  async login(input: z.infer<typeof loginSchema>) {
    const user = await this.users.findByEmail(input.email)
    if (!user) throw new InvalidCredentialsError('E-mail ou senha inválidos')
    const ok = await bcrypt.compare(input.password, user.passwordHash)
    if (!ok) throw new InvalidCredentialsError('E-mail ou senha inválidos')
    return serializeUser(user)
  }

  async getMe(userId: string) {
    const user = await this.users.findById(userId)
    if (!user) throw new HttpError(401, 'unauthorized', 'Usuário não encontrado')
    return serializeUser(user)
  }

  async findPublicById(userId: string): Promise<PublicUser | null> {
    const user = await this.users.findById(userId)
    return user ? serializeUser(user) : null
  }
}
