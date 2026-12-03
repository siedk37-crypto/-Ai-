'use strict';

const { normalizeChatRequest } = require('./contracts');
const { createModelGateway } = require('../model-gateway');

function createChatEngine(options = {}) {
  const gateway = options.gateway || createModelGateway(options);

  return {
    async run(input, runOptions = {}) {
      const request = normalizeChatRequest(input);
      const result = await gateway.complete(request, { signal: runOptions.signal });
      return {
        ok: true,
        text: result.text,
        provider: result.provider,
        meta: {
          attempts: result.attempts,
          messageCount: request.messages.length
        }
      };
    },
    getStatus() {
      return gateway.getStatus();
    }
  };
}

module.exports = { createChatEngine };
