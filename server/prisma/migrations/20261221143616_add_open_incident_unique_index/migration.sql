-- Enforce at most one OPEN incident per monitor.
CREATE UNIQUE INDEX "Incident_monitorId_open_key"
ON "Incident"("monitorId")
WHERE "status" = 'OPEN';
