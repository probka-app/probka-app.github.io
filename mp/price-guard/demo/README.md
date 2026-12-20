# Demo data (synthetic only)

`old.csv` and `new.csv` are invented price lists. No real shop, supplier, SKU or price.
They deliberately contain every case Price Guard must catch: unchanged, up, down, a sharp
change (x10 typo), new and missing items, a duplicate SKU, a case-only SKU mismatch
(`ab-800` vs `AB-800`), text instead of a price, zero, negative, empty price, an ambiguous
number (`1,250`), a row without SKU, a field with `;` inside quotes, and formula-injection
text (`=HYPERLINK…`, `+380…`, `@SUM…`). Old file: `;` + comma decimals; new file: `,` + dot decimals.
