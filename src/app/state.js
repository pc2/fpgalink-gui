// Shared mutable app state. The original code used globals (`app`, `example`);
// this module plays that role for the ES-module port.
export const app = {
  view: null,
  toolbar: null,
  readOnly: false,
};
