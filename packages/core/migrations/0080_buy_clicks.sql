-- How many times a shop's button was pressed each day (UTC). Nothing about who pressed it. Add-only.
CREATE TABLE `buy_clicks` (
	`day` text NOT NULL,
	`retailer` text NOT NULL,
	`clicks` integer NOT NULL,
	PRIMARY KEY(`day`, `retailer`)
);
