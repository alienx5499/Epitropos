// Takes the value as an argument so only a composition root ever touches process.env.
export const required = (name: string, value: string | undefined): string => {
  if (!value) throw new Error(`missing env var ${name}`);
  return value;
};
