import webpushImport from 'web-push'

const webpush = webpushImport.generateVAPIDKeys ? webpushImport : webpushImport.default
const keys = webpush.generateVAPIDKeys()
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`)
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`)
console.log('VAPID_SUBJECT=mailto:you@example.com')
