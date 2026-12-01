import axios from 'axios'
import { computed, reactive } from 'vue'

export const API_URL = import.meta.env.VITE_API_URL

const DEFAULT_RETRY_AFTER_SECONDS = 60
let cooldownTimer = null

// Shared UI state only. The actual request limit remains enforced by the API.
export const rateLimitState = reactive({
  retryAfterSeconds: 0,
})

export const isRateLimited = computed(() => rateLimitState.retryAfterSeconds > 0)

const startCooldown = (retryAfter) => {
  const seconds = Number.parseInt(retryAfter, 10)
  rateLimitState.retryAfterSeconds = Number.isFinite(seconds) && seconds > 0
    ? seconds
    : DEFAULT_RETRY_AFTER_SECONDS

  if (cooldownTimer) clearInterval(cooldownTimer)

  cooldownTimer = setInterval(() => {
    rateLimitState.retryAfterSeconds = Math.max(0, rateLimitState.retryAfterSeconds - 1)
    if (rateLimitState.retryAfterSeconds === 0) {
      clearInterval(cooldownTimer)
      cooldownTimer = null
    }
  }, 1000)
}

const api = axios.create({
  baseURL: API_URL,
  timeout: 10_000,
})

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 429) {
      startCooldown(error.response.headers?.['retry-after'])
    }
    return Promise.reject(error)
  },
)

export default api
