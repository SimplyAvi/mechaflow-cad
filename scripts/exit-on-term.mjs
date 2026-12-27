// Node ends on a termination signal without running its 'exit' handlers, and those handlers are where a program
// stops the process groups it started: Playwright its web servers, the smoke scripts the servers and smokes they
// start. A runner that cancels a run signals only the run's own process group, so those groups would outlive it and
// keep their ports. Exiting on the signal runs the handlers; 143 is the status a shell reports for a program the
// signal ended.
process.on('SIGTERM', () => process.exit(143));
