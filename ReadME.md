# Proton Lumo Pi provider

This Pi extension discovers the available Proton Lumo models and streams chat
through Lumo's OpenAI-compatible Chat Completions API.

Install the package dependencies, then load the extension with:

```powershell
pi -e .\src\index.ts
```

The extension uses Lumo's guest endpoint and does not require an API key.
