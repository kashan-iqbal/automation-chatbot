import { serve } from 'inngest/next';
import { inngest } from '@/lib/inngest/client';
import {
  processTaskBackgroundJob,
  dailySyncScheduledJob,
} from '@/lib/inngest/functions';
import { routineExecutor, routineScheduler } from '@/lib/inngest/routines';
import { historyRetentionSweep } from '@/lib/inngest/retention';

// Create an API route that serves Inngest functions
export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [
    processTaskBackgroundJob,
    dailySyncScheduledJob,
    routineScheduler,
    routineExecutor,
    historyRetentionSweep,
  ],
});
