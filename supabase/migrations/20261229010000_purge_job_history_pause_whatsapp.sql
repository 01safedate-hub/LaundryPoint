-- Keep 7 days of background-job history, cleared nightly.
delete from cron.job_run_details where start_time < now() - interval '7 days';

select cron.schedule('purge-job-history-nightly', '40 2 * * *',
  $$delete from cron.job_run_details where start_time < now() - interval '7 days'$$);

-- WhatsApp is not delivering (nothing sent since 4 Dec 2026) and has no inbound messages.
-- Paused, not removed: select cron.alter_job(jobid, active => true) to resume.
select cron.alter_job(jobid, active => false) from cron.job
where jobname in ('whatsapp-worker-every-minute','whatsapp-inbound-processor-every-minute',
  'whatsapp-session-expiry-every-minute','expire-staff-support-handoffs');
