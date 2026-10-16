# ClearSpend backup format (version 1)

A backup is a UTF-8 JSON file produced by **Settings → Data → Download backup**. It contains every record ClearSpend stores. It is **not encrypted**, so keep it somewhere private.

```json
{
  "format": "clearspend-backup",
  "version": 1,
  "exportedAt": "2026-10-13T03:11:53.467Z",
  "app": "ClearSpend",
  "data": {
    "transactions": [],
    "categories": [],
    "accounts": [],
    "budgets": [],
    "recurring": [],
    "goals": [],
    "goalEntries": [],
    "settings": null,
    "lessonProgress": [],
    "challenges": [],
    "importBatches": [],
    "checkIns": []
  }
}
```

The record shapes are defined in `src/domain/types.ts` and validated by `src/domain/schemas.ts`. Key points:

| Field | Rule |
|---|---|
| amounts (`amountMinor`, `limitMinor`, `targetMinor`) | positive integers in cents |
| `openingBalanceMinor` | signed integer in cents (negative = owed, for credit cards) |
| dates (`date`, `nextDueDate`, `targetDate`, …) | `YYYY-MM-DD`, must be a real calendar date |
| `month` (budgets) | `YYYY-MM` |
| `type` (transactions) | `income`, `expense`, `refund` or `transfer` |
| timestamps | ISO 8601 strings |
| `isDemo` | `true` marks sample data |

Missing arrays default to empty; a missing `settings` object is allowed.

## Restoring

Restoring (Settings → Data, or "Restore backup" on the welcome screen) always validates the **entire** file first. If any record is invalid, nothing is changed and the problems are listed with the table, record number and field. Files from a newer format version are refused.

- **Merge** adds records whose ids don't exist yet; existing records are never changed. Categories (same kind and name) and accounts (same name) from another device are mapped onto the existing ones instead of being duplicated. Records that would clash with an existing budget (same month and category), bill payment (same bill and due date) or challenge period are skipped.
- **Replace** deletes all current data and loads the backup, in one database transaction. If anything fails, the existing data is left untouched.

References to missing records are repaired, not dropped. A transaction pointing to a missing category becomes uncategorized. A missing account link is cleared, and a transfer that loses an account is kept but excluded, with a note asking you to choose its accounts again. Budgets and goal entries whose category or goal is missing are skipped, and the restore preview lists these repairs before you confirm.
