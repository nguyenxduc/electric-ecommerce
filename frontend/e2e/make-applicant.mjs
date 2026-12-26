// Tao user moi (da xac minh email, mat khau giong tai khoan seed) + don mo shop pending.
// In email ra stdout cho spec dang nhap. Dung prisma cua backend.
import { prisma } from '../../backend/lib/db.js'

const tag = process.argv[2] || String(Date.now())
const template = await prisma.user.findUnique({ where: { email: 'charlie@example.com' } })
const email = `e2e-kyc-${tag}@example.com`
const user = await prisma.user.create({
  data: { name: 'E2E KYC', email, password_digest: template.password_digest, email_verified: true, role: 'user' }
})
await prisma.shop.create({
  data: { owner_id: user.id, name: `E2E KYC Shop ${tag}`, slug: `e2e-kyc-${tag}`, status: 'pending' }
})
await prisma.$disconnect()
process.stdout.write(email)
