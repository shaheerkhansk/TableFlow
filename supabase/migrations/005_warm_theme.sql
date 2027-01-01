set local search_path = tableflow, public;
alter table restaurants alter column theme set default 'dark';
alter table restaurants alter column brand_color set default '#c2410c';
