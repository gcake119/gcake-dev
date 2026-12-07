## Purpose

Provide authenticated, read-only browser agent access to the Admin views.

## ADDED Requirements

### Requirement: Authenticated read-only Admin agent access
The Admin SHALL expose named browser tools for searching approved metadata and navigating read-only views while authenticated.

#### Scenario: Find records and switch views
- **GIVEN** a signed-in owner with loaded article, series and publication metadata
- **WHEN** the agent searches for records, selects an article series filter or switches publishing views
- **THEN** it receives only matching permitted metadata and the requested view or filter is visible

#### Scenario: Inspect publication evidence
- **GIVEN** the publishing list contains a record
- **WHEN** the agent opens its timeline
- **THEN** the matching timeline is loaded through the same read path as the visible control

#### Scenario: Reject writes, private fields and interrupted editing
- **GIVEN** the owner is signed out, editing unsaved work, or receives an unsupported action
- **WHEN** the agent requests state, data or navigation
- **THEN** unauthenticated reads, out-of-scope actions and navigation that would interrupt editing are denied, and responses omit draft bodies, media, credentials and raw provider payloads
