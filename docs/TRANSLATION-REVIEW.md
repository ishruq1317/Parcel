# Translation review

English is the source language. The five other languages were written by an AI model, not by a
professional translator, and **no native speaker has reviewed any of them yet**. That includes the
legal templates, which are also still awaiting legal review (see the README).

| File | Language | Messages | Status |
| --- | --- | --- | --- |
| `src/locales/en.json` | English | 772 | Source text |
| `src/locales/de.json` | Deutsch | 772 | Awaiting review by a native speaker |
| `src/locales/fr.json` | Français | 772 | Awaiting review by a native speaker |
| `src/locales/es.json` | Español | 772 | Awaiting review by a native speaker |
| `src/locales/it.json` | Italiano | 772 | Awaiting review by a native speaker |
| `src/locales/pt.json` | Português | 772 | Awaiting review by a native speaker |

Each file holds everything for its language: the interface, the cookie banner and the four legal
templates (privacy, cookies, terms, imprint).

## What is checked automatically

`npm test` runs `src/locales/locales.test.ts`, which fails when a language file

- misses a key that English has, or has one that English does not,
- has a list of a different length,
- drops or renames a `{{placeholder}}`,
- has different inline tags (`<b>`, `<a>` …).

It cannot tell whether a sentence reads well. That is the reviewer's job.

## Choices made, for the reviewer to confirm

| Language | Form of address | Notes |
| --- | --- | --- |
| de | formal, "Sie" | "Grundstück" for plot; Ctrl key shown as "Strg" |
| fr | formal, "vous" | "terrain" for plot; a no-break space before `:` `?` `!` `;` |
| es | informal, "tú"; formal in the legal templates | "terreno" for plot, because "parcela" is also the product name |
| it | informal, "tu"; impersonal in the legal templates | "terreno" for plot |
| pt | European Portuguese, formal third person ("o seu …"; "você" in four places) | "terreno" for plot, because "parcela" is also the product name |

In every language:

- The product name "Parcela" and the word "Demo" on demo content are kept recognisable.
- `[PLACEHOLDERS]` in the legal templates are translated inside their brackets and still need real
  values.
- Numbers, prices, areas and dates are not translated by hand. They come from the browser's `Intl`
  formatting for the chosen language.
- Demo listings (titles and descriptions in the database) are in English in every language.

## Where the translation is least sure

Look at these first.

| Language | Key | Current text | Doubt |
| --- | --- | --- | --- |
| de | `nav.how` | So funktioniert’s | Colloquial contraction next to formal "Sie" elsewhere |
| de | `consent.cat.preferences.title` | Einstellungen | Could be read as "settings" in general; "Präferenzen" is the alternative |
| de, it, pt | `nav.pipeline` | Pipeline | Left in English as sales jargon; a plain word may serve owners better |
| fr | `nav.pipeline` | Suivi des demandes | Longer than the English; check it fits the navigation |
| fr | `plot.compareSame` | Dans la médiane de … | "Proche de la médiane" may be more natural |
| fr | `pricing.example` | Tarifs donnés à titre d’exemple | Long for a badge |
| es | `nav.pipeline` | Seguimiento | Vague without context |
| es | `wizard.documentHint` | Una nota simple del registro de la propiedad … | "Nota simple" is specific to Spain |
| it | `footer.imprint` | Note legali sul gestore | Italy has no direct equivalent of an imprint |
| it | `enquiry.stage.replied` | Risposta | Noun where the other stages are participles |
| it | `wizard.documentHint` | Una visura catastale … | Specific to Italy |
| pt | `footer.imprint` | Ficha legal | Portugal has no direct equivalent of an imprint |
| pt | `enquiry.finance.mortgage` | Crédito ou crédito à habitação | "Crédito à habitação" is for homes, not bare land |
| pt | `wizard.documentHint` | Uma certidão do registo predial … | Specific to Portugal |
| all | `legal.*` | | How the GDPR and its articles are cited, and every legal term. Needs a lawyer who reads the language, not only a native speaker |

Land-register terms differ by country, not only by language (Germany, Austria and Switzerland;
Spain and Latin America; Portugal and Brazil). The texts above pick one country's word.

## How to review

1. Open the file for your language next to `src/locales/en.json`.
2. Change the text only, never the keys, the `{{placeholders}}` or the tags.
3. Run `npm test`.
4. Look at the pages at 360 px wide: German and French run longest, and
   `tests/e2e/public.spec.ts` checks that nothing sticks out.
5. Change the status in the table above, with your name and the date.
