/* The walkthrough has its own ports, so it can run beside the gate. Imported before
 * ../gate/environment, which reads these. */
process.env.GATE_API_PORT ||= '4790';
process.env.GATE_WEB_PORT ||= '4791';

export {};
