import {
  pgTable,
  text,
  jsonb,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const packs = pgTable(
  "part_packs",
  {
    id: text("id").primaryKey(),
    owner: text("owner").notNull(),
    name: text("name").notNull(),
    fingerprint: text("fingerprint").notNull(),
    tags: text("tags").notNull(),
    shape: jsonb("shape").$type<number[]>().notNull(),
    thumbs: jsonb("thumbs").$type<string[]>().notNull(),
    layers: jsonb("layers").notNull(),
    created: timestamp("created").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("part_unique").on(t.owner, t.fingerprint),
    index("part_owner").on(t.owner, t.created),
  ],
);
export const recipes = pgTable(
  "part_recipes",
  {
    id: text("id").primaryKey(),
    owner: text("owner").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    sources: jsonb("sources").$type<string[]>().notNull(),
    color: text("color").notNull(),
    created: timestamp("created").defaultNow().notNull(),
  },
  (t) => [index("recipe_owner").on(t.owner, t.created)],
);
