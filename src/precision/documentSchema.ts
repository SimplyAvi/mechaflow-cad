/* Shape validation against the schema generated from the backend models, so both
 * sides accept the same documents. Referential checks live in documentFile.ts. */
import Ajv2020, { type ErrorObject, type ValidateFunction } from 'ajv/dist/2020';
import schema from '../../schema/document.schema.json';

// Pydantic writes the OpenAPI discriminator `mapping`, which Ajv rejects. It reads the
// same tag from each branch's `const`, which gives one precise error per bad record. Ajv
// applies a discriminator to objects only, so a union also says that it must be one:
// otherwise null or a number would pass here and be refused by the backend.
const forAjv = JSON.parse(JSON.stringify(schema), (key, value: unknown) => {
  if (key === 'mapping') return undefined;
  return value && typeof value === 'object' && 'discriminator' in value ? { type: 'object', ...value } : value;
}) as object;
const ajv = new Ajv2020({ discriminator: true, strict: false, strictNumbers: true });
ajv.addSchema(forAjv, 'document');

/** These reach the screen when a typed value is refused, so say what is wrong with it. */
const describe = (error: ErrorObject): string => {
  const path = error.instancePath || '/';
  if (['exclusiveMinimum', 'minimum', 'maximum'].includes(error.keyword)) {
    return path.endsWith('/revision') ? 'Invalid document revision.' : 'Expected a finite canonical millimetre value within 100,000.';
  }
  if (['minLength', 'maxLength', 'pattern'].includes(error.keyword) && /\/(name|id|\w+Id)$/.test(path)) return 'Invalid identity or name.';
  const extra = (error.params as { additionalProperty?: string }).additionalProperty;
  return `Invalid document: ${path} ${error.message}${extra ? ` '${extra}'` : ''}.`;
};

export function assertShape(definition: 'DocumentFile' | 'PartDocument' | 'AssemblyDocument' | 'MachineProfile', value: unknown): void {
  const validate = ajv.getSchema(definition === 'DocumentFile' ? 'document' : `document#/$defs/${definition}`) as ValidateFunction;
  if (!validate(value)) throw Error(describe(validate.errors![0]));
}
