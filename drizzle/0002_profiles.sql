ALTER TABLE players ADD COLUMN availability TEXT NOT NULL DEFAULT 'Disponible para misiones';
--> statement-breakpoint
ALTER TABLE players ADD COLUMN discoverable INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE players ADD COLUMN presence INTEGER NOT NULL DEFAULT 0;
