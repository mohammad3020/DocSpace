# Spike: Cursor AI Provider

## Goal

Determine whether Cursor exposes an official API usable as a DocSpace provider adapter.

## Rules

- Official integrations only
- No browser-session reuse or unofficial credential extraction

## Current finding (implementation default)

No documented general-purpose third-party inference API equivalent to OpenAI/Anthropic was found for embedding Cursor chat into external desktop apps.

## Product behavior

- Provider slot remains in Settings
- Status: `unavailable` with clear message
- OpenAI, Anthropic, and OpenRouter ship as working MVP providers
