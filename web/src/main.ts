import { createApp } from 'vue'
import '@fontsource-variable/noto-sans-sc'
import App from './App.vue'
import { router } from './router'
import './styles.css'
import './folio-theme.css'

createApp(App).use(router).mount('#app')
