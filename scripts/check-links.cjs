// Controleert dat elke lokale .html-verwijzing in de HTML-bestanden naar
// een bestaand bestand wijst (na de hernoemingen van issue #12).
const fs = require('fs')
const path = require('path')

const htmlFiles = fs.readdirSync('.').filter((f) => f.endsWith('.html'))
let broken = 0
let checked = 0

for (const file of htmlFiles) {
  const content = fs.readFileSync(file, 'utf8')
  const refs = [...content.matchAll(/(?:href|src)="([^"]+\.html[^"]*)"/g)].map((m) => m[1])
  for (const ref of refs) {
    if (/^https?:|^mailto:|^#/.test(ref)) continue
    const target = ref.split('?')[0].split('#')[0]
    checked++
    if (!fs.existsSync(path.join('.', target))) {
      console.log(`BROKEN: ${file} -> ${ref}`)
      broken++
    }
  }
}
console.log(`${checked} lokale verwijzingen gecontroleerd, ${broken} gebroken`)
process.exit(broken ? 1 : 0)
