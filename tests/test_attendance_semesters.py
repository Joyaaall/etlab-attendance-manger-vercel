"""Synthetic portal contract tests; no authenticated upstream data."""
import unittest
from unittest.mock import patch

from app import create_app
from test_api import response


def monthly(semester, link=True):
    return f'''<select name="semester"><option value="4" {'selected' if semester == 4 else ''}>IV</option>
    <option value="5" {'selected' if semester == 5 else ''}>V</option></select>
    <select name="month"><option value="9" selected>Sep</option></select>
    <select name="year"><option value="2026" selected>2026</option></select>
    <form><input type="hidden" name="YII_CSRF_TOKEN" value="synthetic-csrf"></form>
    {f'<a href="/ktuacademics/student/viewattendancesubjectdutyleave/account-register-{semester}">Summary with duty leave</a>' if link else ''}'''


def register(semester, verified=True):
    select = f'<select name="semester"><option value="{semester}" selected>Semester</option></select>' if verified else ''
    return select + f'''<table class="items"><tr><th>Reg</th><th>Roll</th><th>Name</th>
    <th>SUB{semester}</th><th>Total</th><th>Percentage</th></tr>
    <tr><td>TEST</td><td>1</td><td>Fixture</td><td>{semester}/10 (50%)</td>
    <td>{semester}/10</td><td>50%</td></tr></table>'''


class AttendanceSemesterTests(unittest.TestCase):
    def setUp(self):
        self.client = create_app().test_client()
        self.auth = {'Authorization': 'synthetic-session'}

    def test_switch_uses_link_from_requested_semester_not_guessed_register_id(self):
        def get(url, **kwargs):
            if url.endswith('/attendance'):
                return response(monthly(5), url=url)
            # This synthetic portal ignores a made-up register identifier and
            # returns its current semester, reproducing the misleading UI.
            semester = 4 if url.endswith('/account-register-4') else 5
            return response(register(semester), url=url)

        with patch('requests.get', side_effect=get) as upstream, patch('requests.post', return_value=response(monthly(4))) as post:
            result = self.client.get('/api/attendance?semester=4', headers=self.auth)
        self.assertEqual(result.status_code, 200)
        self.assertIn('SUB4', result.json)
        self.assertNotIn('SUB5', result.json)
        self.assertEqual(post.call_args.kwargs['data']['semester'], 4)
        self.assertEqual(post.call_args.kwargs['data']['YII_CSRF_TOKEN'], 'synthetic-csrf')
        self.assertTrue(upstream.call_args.args[0].endswith('/account-register-4'))


    def test_register_without_semester_confirmation_is_not_trusted(self):
        # A link can be account-wide even after the monthly form switches.
        html = register(5, verified=False)
        with patch('requests.get', side_effect=[response(monthly(5)), response(html)]):
            result = self.client.get('/api/attendance?semester=5', headers=self.auth)
        self.assertEqual(result.status_code, 502)

    def test_unconfirmed_semester_never_returns_current_register(self):
        with patch('requests.get', return_value=response(monthly(5))) as get, patch('requests.post', return_value=response(monthly(5))):
            result = self.client.get('/api/attendance?semester=4', headers=self.auth)
        self.assertEqual(result.status_code, 502)
        self.assertNotIn('SUB5', result.json)
        self.assertEqual(get.call_count, 1)

    def test_missing_ambiguous_or_external_link_fails_closed(self):
        path = '/ktuacademics/student/viewattendancesubjectdutyleave/'
        for links in ['', f'<a href="https://other.etlab.app{path}opaque">Report</a>',
                      f'<a href="{path}a">A</a><a href="{path}b">B</a>']:
            with self.subTest(links=links), patch('requests.get', return_value=response(monthly(5, link=False) + links)) as get:
                result = self.client.get('/api/attendance?semester=5', headers=self.auth)
            self.assertEqual(result.status_code, 502)
            self.assertEqual(get.call_count, 1)

    def test_current_semester_uses_discovered_link_without_post(self):
        with patch('requests.get', side_effect=[response(monthly(5)), response(register(5))]) as get, patch('requests.post') as post:
            result = self.client.get('/api/attendance?semester=5', headers=self.auth)
        self.assertEqual(result.status_code, 200)
        post.assert_not_called()
        self.assertTrue(get.call_args.args[0].endswith('/account-register-5'))

    def test_expired_session_at_post_or_register_returns_401(self):
        login = response('<input name="LoginForm[username]">')
        with patch('requests.get', return_value=response(monthly(5))), patch('requests.post', return_value=login):
            self.assertEqual(self.client.get('/api/attendance?semester=4', headers=self.auth).status_code, 401)
        with patch('requests.get', side_effect=[response(monthly(5)), login]):
            self.assertEqual(self.client.get('/api/attendance?semester=5', headers=self.auth).status_code, 401)

    def test_register_explicitly_returning_wrong_semester_is_rejected(self):
        with patch('requests.get', side_effect=[response(monthly(5)), response(monthly(4) + register(4))]):
            result = self.client.get('/api/attendance?semester=5', headers=self.auth)
        self.assertEqual(result.status_code, 502)
        self.assertNotIn('SUB4', result.json)


if __name__ == '__main__':
    unittest.main()
