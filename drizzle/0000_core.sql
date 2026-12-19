CREATE TABLE players(id TEXT PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE NOT NULL, adult INTEGER NOT NULL, city TEXT NOT NULL, avatar TEXT NOT NULL, bio TEXT NOT NULL, created INTEGER DEFAULT (unixepoch()));
--> statement-breakpoint
CREATE TABLE crews(id TEXT PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE NOT NULL, owner TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL, city TEXT NOT NULL, mode TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE members(crew TEXT NOT NULL, player TEXT NOT NULL, role TEXT NOT NULL, PRIMARY KEY(crew,player));
--> statement-breakpoint
CREATE TABLE invites(code TEXT PRIMARY KEY, crew TEXT NOT NULL, expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE requests(crew TEXT NOT NULL, player TEXT NOT NULL, PRIMARY KEY(crew,player));
--> statement-breakpoint
CREATE TABLE friends(sender TEXT NOT NULL, receiver TEXT NOT NULL, accepted INTEGER DEFAULT 0, PRIMARY KEY(sender,receiver));
--> statement-breakpoint
CREATE TABLE blocks(sender TEXT NOT NULL, receiver TEXT NOT NULL, PRIMARY KEY(sender,receiver));
--> statement-breakpoint
CREATE TABLE missions(id TEXT PRIMARY KEY, owner TEXT NOT NULL, player TEXT NOT NULL, crew TEXT, title TEXT NOT NULL, description TEXT NOT NULL, difficulty INTEGER NOT NULL, state TEXT NOT NULL, proof TEXT, due TEXT, updated INTEGER DEFAULT (unixepoch()));
--> statement-breakpoint
CREATE INDEX missions_player ON missions(player,updated);
--> statement-breakpoint
CREATE TABLE ledger(id TEXT PRIMARY KEY, player TEXT NOT NULL, crew TEXT, xp INTEGER NOT NULL, coins INTEGER NOT NULL, created INTEGER DEFAULT (unixepoch()));
--> statement-breakpoint
CREATE INDEX ledger_wallet ON ledger(player,crew);
--> statement-breakpoint
CREATE TABLE rewards(id TEXT PRIMARY KEY, crew TEXT NOT NULL, owner TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL, price INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE redemptions(id TEXT PRIMARY KEY, reward TEXT NOT NULL, player TEXT NOT NULL, state TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE messages(id INTEGER PRIMARY KEY AUTOINCREMENT, sender TEXT NOT NULL, target TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL, created INTEGER DEFAULT (unixepoch()));
--> statement-breakpoint
CREATE INDEX messages_channel ON messages(kind,target,id);
--> statement-breakpoint
CREATE TABLE locations(player TEXT PRIMARY KEY, mode TEXT NOT NULL, target TEXT, lat REAL NOT NULL, lon REAL NOT NULL, expires INTEGER NOT NULL, updated INTEGER DEFAULT (unixepoch()));
