Synthetic fixtures for discover.mjs (unit.mjs, "discover:" checks). Every
host is under .test, every employer and posting is made up; nothing here is
a real site. world.json maps each address to the answer a site would give
(status, headers, a file in this folder or an inline body); unit.mjs serves
them through a fake fetch, so no request leaves the machine.
