import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('common', '0001_initial'),
        ('timetrack', '0004_record_labels'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='Metric',
            fields=[
                ('id', models.AutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(max_length=120, verbose_name='nome')),
                ('unit', models.CharField(max_length=40, verbose_name='unidade')),
                ('description', models.TextField(blank=True, verbose_name='descrição')),
                ('created_at', models.DateTimeField(auto_now_add=True, verbose_name='criada em')),
                ('updated_at', models.DateTimeField(auto_now=True, verbose_name='atualizada em')),
                ('owner', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='timetrack_metrics', to=settings.AUTH_USER_MODEL, verbose_name='proprietário')),
                ('concepts', models.ManyToManyField(blank=True, related_name='metrics', to='timetrack.concept', verbose_name='conceitos')),
                ('labels', models.ManyToManyField(blank=True, related_name='timetrack_metrics', to='common.label', verbose_name='etiquetas')),
            ],
            options={'verbose_name': 'métrica', 'verbose_name_plural': 'métricas', 'ordering': ['name', 'id']},
        ),
        migrations.CreateModel(
            name='MetricMeasurement',
            fields=[
                ('id', models.AutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('value', models.DecimalField(decimal_places=6, max_digits=18, verbose_name='valor')),
                ('measured_on', models.DateField(verbose_name='data da medição')),
                ('created_at', models.DateTimeField(auto_now_add=True, verbose_name='registrada em')),
                ('metric', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='measurements', to='timetrack.metric', verbose_name='métrica')),
                ('time_entry', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='metric_measurements', to='timetrack.timeentry', verbose_name='sessão do TimeTrack')),
            ],
            options={'verbose_name': 'medição de métrica', 'verbose_name_plural': 'medições de métricas', 'ordering': ['measured_on', 'created_at', 'id']},
        ),
        migrations.AddConstraint(
            model_name='metric', constraint=models.UniqueConstraint(fields=('owner', 'name'), name='timetrack_metric_owner_name_uniq'),
        ),
        migrations.AddIndex(
            model_name='metricmeasurement', index=models.Index(fields=['metric', 'measured_on'], name='timetrack_m_metric__60b414_idx'),
        ),
    ]
