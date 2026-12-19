CREATE TABLE events(id TEXT PRIMARY KEY, owner TEXT NOT NULL, crew TEXT, name TEXT NOT NULL, description TEXT NOT NULL, starts INTEGER NOT NULL, city TEXT NOT NULL, place TEXT NOT NULL, capacity INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX events_schedule ON events(starts,crew);
--> statement-breakpoint
CREATE TABLE attendance(event TEXT NOT NULL, player TEXT NOT NULL, PRIMARY KEY(event,player));
--> statement-breakpoint
CREATE TABLE reports(id TEXT PRIMARY KEY, reporter TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL, reason TEXT NOT NULL, created INTEGER DEFAULT (unixepoch()), status TEXT DEFAULT 'open');
--> statement-breakpoint
CREATE TABLE restrictions(player TEXT PRIMARY KEY, created INTEGER DEFAULT (unixepoch()));
