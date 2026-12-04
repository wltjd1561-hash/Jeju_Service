import { Store } from '../src/server/store'
const action = process.argv[2]
if (!['migrate', 'seed'].includes(action)) throw new Error('Expected migrate or seed.')
const store = new Store()
if (action === 'seed') store.seed()
store.db.close()
console.log(action + ' completed for the local demo database.')
