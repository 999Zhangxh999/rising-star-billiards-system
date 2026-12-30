import { checkDatabase, createGateway } from './gateway.js'

const origin = process.env.API_ORIGIN || 'http://127.0.0.1:18080'
const port = Number(process.env.PORT || 8787)
if (!Number.isInteger(port) || port < 1 || port > 65535 ||
    !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin) || Number(new URL(origin).port || 80) === port) {
  throw new Error('Use different local ports for the customer H5 and Spring Boot.')
}

await checkDatabase(origin).catch(() => {
  throw new Error('Start the MySQL backend before launching the customer UI: ' + origin)
})
createGateway(origin).listen(port, '127.0.0.1', () =>
  console.log('Customer H5 http://127.0.0.1:' + port + ' -> ' + origin))
