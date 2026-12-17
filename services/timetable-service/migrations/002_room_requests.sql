-- An approved room request can move a weekly session to another room; the change history says so.
alter table changes drop constraint changes_source_check;
alter table changes add constraint changes_source_check check (source in ('edit','simulation','delete','create','room_request'));
