-- New haulers start at the 25 mile Hauler radius (free launch gives everyone that), not 10.
-- Existing haulers still at the old default of 10 are raised once.
alter table jj.accounts alter column radius_mi set default 25;
update jj.accounts set radius_mi = 25 where radius_mi = 10 and role = 'hauler';
