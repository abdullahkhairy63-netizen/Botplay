-- Per-monster procedural visual genome. Safe additive migration.
ALTER TABLE monsters ADD COLUMN phenotype_json TEXT;
