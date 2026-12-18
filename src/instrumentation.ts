// Runs once when the server starts, before it answers any request.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { migrateDatabase } = await import('./db')
  await migrateDatabase()
  const { phoneAddresses } = await import('./lib/phone-access')
  // With phone access on, this prints the address to open on a phone.
  phoneAddresses()
}
